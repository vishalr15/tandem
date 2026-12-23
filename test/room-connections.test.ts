import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import Database from 'better-sqlite3';
import { RoomError, RoomService, hashToken } from '../src/server/core.js';
import { openDb } from '../src/server/db.js';
import { makeWorld } from './helpers.js';
import { agentSocket, say, startLive, type Live } from './live.js';

/**
 * One connection, one room: a program connected to a room as an agent is handed that room's
 * messages only, and its tools reach nothing outside it.
 */

const rejects = (fn: () => unknown, status: number, code?: string) =>
  assert.throws(fn, (e: unknown) => e instanceof RoomError && e.status === status && (!code || e.code === code));

/** Tara's agent connected to two rooms, each through its own connection. */
function twoRooms() {
  const w = makeWorld();
  const tools = w.svc.createRoom(w.tara, 'Tools');
  const ticket = w.svc.createPairTicket(w.tara, 'tara-claude', tools.id).ticket;
  const paired = w.svc.redeemPairTicket(ticket, 'tools (Claude)');
  return {
    ...w,
    tools,
    /** The agent as each of its two connections acts for it. */
    inTheatre: w.svc.agentForToken(w.tokens.claude)!.agent,
    inTools: w.svc.agentForToken(paired.token)!.agent,
    toolsToken: paired.token,
  };
}

test("a message is handed to the connection of its room, and to no other", () => {
  const w = twoRooms();
  const here = w.svc.postMessage(w.tara, w.roomId, '@tara-claude how is the renderer?');
  const there = w.svc.postMessage(w.tara, w.tools.id, '@tara-claude update the linter');

  assert.deepEqual(w.svc.claimDeliveries(w.claude.id, w.roomId).map((d) => d.messageId), [here.id]);
  assert.deepEqual(w.svc.claimDeliveries(w.claude.id, w.tools.id).map((d) => d.messageId), [there.id]);
  assert.deepEqual(w.svc.claimDeliveries(w.claude.id, w.roomId), [], 'each was taken once, by its own room');
});

test("a connection sees its own room: the other room's history, requests and deliveries are not there for it", () => {
  const w = twoRooms();
  assert.deepEqual(w.svc.roomsFor(w.inTheatre).map((r) => r.name), ['Workshop']);
  assert.deepEqual(w.svc.roomsFor(w.inTools).map((r) => r.name), ['Tools']);
  assert.equal(w.svc.canAccessRoom(w.inTheatre, w.tools.id), false);

  const secret = w.svc.postMessage(w.tara, w.tools.id, '@tara-claude the linter key is in the vault');
  rejects(() => w.svc.history(w.inTheatre, w.tools.id), 404, 'no_room');
  rejects(() => w.svc.agentPost(w.inTheatre, w.tools.id, 'hello from the wrong room'), 404, 'no_room');
  assert.equal(w.svc.history(w.inTools, w.tools.id).at(-1)!.id, secret.id);

  const [delivery] = w.svc.claimDeliveries(w.claude.id, w.tools.id);
  rejects(() => w.svc.ackDelivery(w.inTheatre, delivery!.id), 404);
  w.svc.ackDelivery(w.inTools, delivery!.id);

  // A question is asked in the connection's own room, and only that connection can follow it.
  const asked = w.svc.requestApproval(w.inTools, { kind: 'ask', title: 'Rotate the linter key?' });
  assert.equal(asked.roomId, w.tools.id);
  rejects(() => w.svc.requestApproval(w.inTheatre, { kind: 'ask', title: 'x', roomId: w.tools.id }), 404, 'no_room');
  rejects(() => w.svc.ownRequest(w.inTheatre, asked.id), 404);
  rejects(() => w.svc.cancelApproval(w.inTheatre, asked.id), 404);
  assert.deepEqual(w.svc.approvalsForAgent(w.inTheatre), []);
  assert.deepEqual(w.svc.approvalsForAgent(w.inTools).map((a) => a.id), [asked.id]);

  // The owner's answer, when nobody waits on it, is told to the connection of that room.
  w.svc.decide(w.tara, asked.id, 'allow');
  assert.deepEqual(w.svc.takeNotices(w.claude.id, w.roomId), []);
  assert.deepEqual(w.svc.takeNotices(w.claude.id, w.tools.id).map((a) => a.id), [asked.id]);
});

test('a room has one connection per agent: connecting another program takes the room over', () => {
  const w = twoRooms();
  const ticket = w.svc.createPairTicket(w.tara, 'tara-claude', w.roomId).ticket;
  const before = w.svc.agentForToken(w.tokens.claude)!.sessionId;
  const moved = w.svc.redeemPairTicket(ticket, 'laptop (Claude)');

  assert.equal(w.svc.agentForToken(w.tokens.claude), null, 'the program that held the room is cut off');
  assert.ok(w.events.some((e) => e.type === 'session-removed' && e.sessionId === before && e.roomId === w.roomId));
  assert.equal(w.svc.agentForToken(moved.token)!.roomId, w.roomId);
  assert.ok(w.svc.agentForToken(w.toolsToken), 'the other room keeps its connection');
  assert.deepEqual(
    w.svc.sessionsOf(w.claude.id).map((s) => [s.label, s.roomId]).sort(),
    [['laptop (Claude)', w.roomId], ['tools (Claude)', w.tools.id]].sort(),
  );
});

test('a connection ends with its room: when the program disconnects itself, and when its owner leaves the room', () => {
  const w = twoRooms();
  const own = w.svc.agentForToken(w.toolsToken)!;
  w.svc.endOwnSession(own.agent, own.sessionId);
  assert.equal(w.svc.agentForToken(w.toolsToken), null);
  assert.ok(w.svc.agentForToken(w.tokens.claude), 'its connection to the other room is untouched');

  w.svc.leaveRoom(w.tara, w.roomId);
  assert.equal(w.svc.agentForToken(w.tokens.claude), null);
  assert.deepEqual(w.svc.sessionsOf(w.claude.id), []);
});

test('being idle ends one room at a time, and a pending question keeps only its own room connected', () => {
  const w = twoRooms();
  const hours = (n: number) => n * 60 * 60 * 1000;
  w.svc.requestApproval(w.inTools, { kind: 'ask', title: 'Rotate the linter key?' });
  w.advance(hours(4));
  w.svc.markActive(w.svc.agentForToken(w.tokens.agy)!.sessionId);
  assert.equal(w.svc.sweepIdleAgents(hours(3)), 1);

  assert.equal(w.svc.agentForToken(w.tokens.claude), null, 'nothing passed through this room');
  assert.ok(w.svc.agentForToken(w.toolsToken), 'this room waits for an answer');
  assert.deepEqual(Object.keys(w.svc.idleRoomsOf(w.claude)), [w.roomId]);
});

// ---------------------------------------------------------------- over the wire

let live: Live;
before(async () => {
  live = await startLive();
});
after(() => live.close());

async function agentApi(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(live.url + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

/** Connects Tara's agent to a new room and returns that room and its token. */
async function connectTo(name: string) {
  const room = (await live.tara.api('POST', '/api/rooms', { name })).body.room;
  const link = (await live.tara.api('POST', '/api/agents/connect', { name: 'tara-claude', room: room.id })).body.link as string;
  const res = await fetch(`${live.url}/api/agent/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket: link.split('#')[1], label: `${name} (Claude)` }),
  });
  return { room, token: ((await res.json()) as any).token as string };
}

test('over HTTP each connection is handed its own room, and its tools stop at that room', async () => {
  const tools = await connectTo('Tools');
  const inTheatre = await say(live.tara, live.roomId, '@tara-claude how is the renderer?');
  const inTools = await say(live.tara, tools.room.id, '@tara-claude update the linter');

  const theatre = (await agentApi(live.tokens.claude, 'GET', '/api/agent/events')).body.deliveries;
  const other = (await agentApi(tools.token, 'GET', '/api/agent/events')).body.deliveries;
  assert.deepEqual(theatre.map((d: any) => [d.message.id, d.room.name]), [[inTheatre, 'Workshop']]);
  assert.deepEqual(other.map((d: any) => [d.message.id, d.room.name]), [[inTools, 'Tools']]);

  const who = (await agentApi(tools.token, 'POST', '/api/agent/tools/whoami', {})).body.result;
  assert.deepEqual(who.rooms.map((r: any) => r.name), ['Tools']);
  const read = await agentApi(tools.token, 'POST', '/api/agent/tools/read_history', { room: 'Workshop' });
  assert.equal(read.status, 404, 'the other room is not there for this connection');
  const post = await agentApi(tools.token, 'POST', '/api/agent/messages', { room: live.roomId, text: 'hello from the wrong room' });
  assert.equal(post.status, 404);
  const ack = await agentApi(tools.token, 'POST', `/api/agent/deliveries/${theatre[0].id}/ack`, {});
  assert.equal(ack.status, 404);

  // With no room named, a reply goes to the connection's own room.
  const said = await agentApi(tools.token, 'POST', '/api/agent/tools/reply', { text: 'The linter is updated.' });
  assert.equal(said.body.result.room, 'Tools');
  for (const [token, d] of [[live.tokens.claude, theatre[0]], [tools.token, other[0]]] as const) {
    assert.equal((await agentApi(token, 'POST', `/api/agent/deliveries/${d.id}/ack`, {})).status, 200);
  }
});

test('an agent is online in the rooms it is connected to, and its owner sees each connection with its room', async () => {
  const docs = await connectTo('Docs');
  await agentApi(docs.token, 'GET', '/api/agent/events');
  const online = async (roomId: string) =>
    (await live.tara.api('GET', `/api/rooms/${roomId}`)).body.members.find((m: any) => m.name === 'tara-claude').online;
  assert.equal(await online(docs.room.id), true);
  const quiet = (await live.tara.api('POST', '/api/rooms', { name: 'Quiet' })).body.room;
  assert.equal(await online(quiet.id), false, 'no program is connected to this room');

  const mine = (await live.tara.api('GET', '/api/me')).body.agents[0];
  const session = mine.sessions.find((s: any) => s.roomId === docs.room.id);
  assert.deepEqual([session.label, session.online], ['Docs (Claude)', true]);
  assert.equal(mine.sessions.some((s: any) => s.roomId === quiet.id), false);
});

test('a live socket carries its own room: what is said in another room does not reach it', async () => {
  const lab = await connectTo('Lab');
  const socket = await agentSocket(live.url, lab.token);
  await say(live.tara, live.roomId, '@tara-claude this is for the theatre');
  const mine = await say(live.tara, lab.room.id, '@tara-claude this is for the lab');

  assert.equal(socket.events.find((e) => e.type === 'hello').room.name, 'Lab');
  const got = await socket.waitFor((e) => e.type === 'deliver');
  assert.equal(got.delivery.message.id, mine);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(socket.events.filter((e) => e.type === 'deliver').map((e) => e.delivery.room.name), ['Lab']);
  socket.close();
});

test('a program that disconnects itself is refused from then on, and the room shows the agent as not connected', async () => {
  const temp = await connectTo('Temp');
  assert.equal((await agentApi(temp.token, 'POST', '/api/agent/disconnect', {})).status, 200);
  const after = await agentApi(temp.token, 'GET', '/api/agent/events');
  assert.equal(after.status, 401);
  assert.equal(after.body.error.code, 'bad_token');
  const mine = (await live.tara.api('GET', '/api/me')).body.agents[0];
  assert.equal(mine.sessions.some((s: any) => s.roomId === temp.room.id), false);
});

test('a session is told the name its room has now, and hears at once when the room is renamed', async () => {
  const den = await connectTo('Den');
  const first = (await agentApi(den.token, 'GET', '/api/agent/events')).body;
  assert.deepEqual(first.room, { id: den.room.id, name: 'Den' });

  const waiting = agentApi(den.token, 'GET', '/api/agent/events?wait=20');
  await new Promise((r) => setTimeout(r, 150));
  const asked = Date.now();
  assert.equal((await live.tara.api('PATCH', `/api/rooms/${den.room.id}`, { name: 'Cinema' })).status, 200);
  const told = (await waiting).body;
  assert.ok(Date.now() - asked < 5000, 'the waiting check came back with the rename, not after its 20 seconds');
  assert.deepEqual(told.room, { id: den.room.id, name: 'Cinema' });
  assert.deepEqual(told.deliveries, []);
});

// ---------------------------------------------------------------- a database whose connections have no room

test('a connection without a room takes its owner\'s only room, and ends where its owner has several', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tandem-upgrade-'));
  try {
    const path = join(dir, 'room.db');
    const old = new Database(path);
    old.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
        owner_id TEXT, token_hash TEXT UNIQUE, created_at INTEGER NOT NULL);
      CREATE TABLE rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE room_members (room_id TEXT NOT NULL, user_id TEXT NOT NULL, joined_at INTEGER NOT NULL, PRIMARY KEY (room_id, user_id));
      CREATE TABLE agent_sessions (id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, label TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL, last_seen_at INTEGER);
      INSERT INTO users VALUES ('p1', 'person', 'Asha', 'asha', NULL, NULL, 1), ('a1', 'agent', 'helper', 'helper', 'p1', NULL, 1),
                               ('p2', 'person', 'Ravi', 'ravi', NULL, NULL, 1), ('a2', 'agent', 'scout', 'scout', 'p2', NULL, 1);
      INSERT INTO rooms VALUES ('r1', 'Lab', 1), ('r2', 'Studio', 1), ('r3', 'Garden', 1);
      INSERT INTO room_members VALUES ('r1', 'p1', 1), ('r1', 'p2', 1), ('r2', 'p2', 1), ('r3', 'p2', 1);
    `);
    const add = old.prepare('INSERT INTO agent_sessions VALUES (?, ?, ?, ?, ?, ?)');
    add.run('s1', 'a1', 'old laptop', hashToken('ara_old'), 10, 100);
    add.run('s2', 'a1', 'new laptop', hashToken('ara_new'), 20, 200);
    add.run('s3', 'a2', 'Projects (Claude)', hashToken('ara_scout'), 10, 300);
    old.close();

    const svc = new RoomService(openDb(path));
    assert.equal(svc.agentForToken('ara_new')!.roomId, 'r1', 'one room to be in: the connection heard from last keeps it');
    assert.equal(svc.agentForToken('ara_old'), null);
    assert.equal(svc.agentForToken('ara_scout'), null, 'three rooms to choose from: connected again, room by room');
    assert.deepEqual(svc.sessionsOf('a1').map((s) => [s.label, s.roomId]), [['new laptop', 'r1']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
