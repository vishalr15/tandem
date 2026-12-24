import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AGENT_RUN_LIMIT, AUTO_AGENT_RUN_LIMIT, RoomError, RoomService } from '../src/server/core.js';
import { openDb } from '../src/server/db.js';
import { runAgentTool } from '../src/server/mcp.js';
import { approvalViewForOwner, roomSummary } from '../src/server/views.js';
import { makeWorld, type World } from './helpers.js';

/**
 * A room answers an agent's requests in one of two ways, set by the agent's owner for that
 * room: the owner is asked each time, or auto mode allows each request as it is made. Every
 * approval leaves a line in the room.
 */

/** A call of Tara's agent through its connection to the Workshop. */
const tool = (w: World, name: string, args: Record<string, unknown>) =>
  runAgentTool(w.svc, { ...w.claude, roomScope: w.roomId }, name, args, undefined, {}) as Promise<any>;

/** The lines the room itself wrote, oldest first. */
const lines = (w: World, roomId = w.roomId) =>
  w.svc
    .history(w.tara, roomId, { limit: 200 })
    .filter((m) => m.senderId === null)
    .map((m) => m.text);

const newLines = (w: World, before: string[]) => lines(w).slice(before.length);

const useTool = (w: World, title: string, detail = '') => w.svc.requestApproval(w.claude, { kind: 'tool', title, detail, roomId: w.roomId });

test('a room asks for permission until the owner sets auto mode, and only for the owner who set it', async () => {
  const w = makeWorld();
  const room = w.svc.getRoom(w.roomId)!;
  assert.equal(roomSummary(w.svc, w.tara, room).approvalMode, 'ask');
  assert.equal(useTool(w, 'run_command').status, 'pending');

  w.svc.setApprovalMode(w.tara, w.roomId, 'auto');
  assert.equal(roomSummary(w.svc, w.tara, room).approvalMode, 'auto');
  assert.equal(roomSummary(w.svc, w.sam, room).approvalMode, 'ask', "Sam's agent still asks Sam");
  assert.equal(w.svc.requestApproval(w.agy, { kind: 'tool', title: 'run_command', roomId: w.roomId }).status, 'pending');

  // Another room of the same owner keeps its own mode.
  const side = w.svc.createRoom(w.tara, 'Side');
  assert.equal(w.svc.requestApproval(w.claude, { kind: 'ask', title: 'Look around', roomId: side.id }).status, 'pending');

  w.svc.setApprovalMode(w.tara, w.roomId, 'ask');
  assert.equal(useTool(w, 'run_command').status, 'pending', 'asked again once it is turned off');

  const who = await tool(w, 'whoami', {});
  assert.equal(who.rooms.find((r: any) => r.name === 'Workshop').auto_mode, false);
});

test('only a person sets the mode, in a room they are in', () => {
  const w = makeWorld();
  const refused = (fn: () => void) => assert.throws(fn, (err: unknown) => err instanceof RoomError);
  refused(() => w.svc.setApprovalMode(w.claude, w.roomId, 'auto'));
  refused(() => w.svc.setApprovalMode(w.tara, w.roomId, 'always' as never));
  const elsewhere = w.svc.createRoom(w.sam, 'Sam only');
  refused(() => w.svc.setApprovalMode(w.tara, elsewhere.id, 'auto'));
  refused(() => w.svc.setApprovalMode(w.tara, w.svc.openDirect(w.tara, w.sam.id).id, 'auto'));
  assert.equal(w.svc.approvalMode(w.tara.id, w.roomId), 'ask');
});

test('in auto mode a question to the owner is allowed at once, answered by the call itself, and noted in the room', async () => {
  const w = makeWorld();
  w.svc.setApprovalMode(w.tara, w.roomId, 'auto');
  const before = lines(w);
  const from = w.events.length;

  const answer = await tool(w, 'ask_owner', { title: 'Install the driver', detail: 'brew install driver' });
  assert.equal(answer.status, 'allowed');
  assert.equal(answer.auto_mode, true);
  assert.deepEqual(w.svc.approvalsForOwner(w.tara.id), [], 'the owner has nothing to answer');
  assert.deepEqual(newLines(w, before), ["Tara's auto mode approved tara-claude's request: Install the driver"]);

  // The agent is not told a second time.
  const told = w.events.slice(from).filter((e) => e.type === 'approval');
  assert.deepEqual(told.map((e) => e.type === 'approval' && [e.approval.status, e.answeredInline]), [['allowed', true]]);
  assert.deepEqual(w.svc.takeNotices(w.claude.id), []);

  // The owner finds it among the decided ones, marked as not their own answer.
  const [kept] = w.svc.decidedForOwner(w.tara.id);
  assert.equal(approvalViewForOwner(w.svc, kept!).auto, true);
});

test('in auto mode a room change asked for by someone else is made at once', async () => {
  const w = makeWorld();
  w.svc.setApprovalMode(w.tara, w.roomId, 'auto');
  w.svc.postMessage(w.sam, w.roomId, '@tara-claude make us a room called Launch');
  w.svc.claimDeliveries(w.claude.id);
  const before = lines(w);

  const made = await tool(w, 'create_room', { name: 'Launch', people: ['Sam'] });
  assert.equal(made.status, 'allowed');
  assert.equal(made.done, true);
  assert.deepEqual(made.added, ['Sam']);
  assert.deepEqual(newLines(w, before), ['Tara\'s auto mode approved tara-claude\'s request: Make the room "Launch" with Sam']);
});

test('in auto mode a reply that would wait is posted, and kept for the owner with what it may hold', () => {
  const w = makeWorld();
  const text = 'The server is at 203.0.113.7';
  const held = w.svc.agentPost(w.claude, w.roomId, text);
  assert.ok('held' in held, 'held while the room asks for permission');
  w.svc.decide(w.tara, held.held.id, 'decline');

  w.svc.setApprovalMode(w.tara, w.roomId, 'auto');
  const before = lines(w);
  const posted = w.svc.agentPost(w.claude, w.roomId, text);
  assert.ok('message' in posted);
  assert.equal(posted.message.text, text);
  assert.deepEqual(newLines(w, before), [], 'the reply is its own line');
  const kept = w.svc.decidedForOwner(w.tara.id).find((a) => a.auto)!;
  assert.equal(kept.kind, 'post');
  assert.equal(kept.detail, text);
  assert.ok(kept.reasons.length);

  // "Ask me before each reply" does not hold replies here either.
  w.svc.updateAgent(w.tara, w.claude.id, { reviewReplies: true });
  const claude = w.svc.getUser(w.claude.id)!;
  assert.ok('message' in w.svc.agentPost(claude, w.roomId, 'all done'));
  w.svc.setApprovalMode(w.tara, w.roomId, 'ask');
  assert.ok('held' in w.svc.agentPost(claude, w.roomId, 'all done again'));
});

test('turning auto mode on allows what waits in that room, and nothing elsewhere', () => {
  const w = makeWorld();
  const side = w.svc.createRoom(w.tara, 'Side');
  const here = [useTool(w, 'run_command'), w.svc.requestApproval(w.claude, { kind: 'ask', title: 'Deploy', roomId: w.roomId })];
  const there = w.svc.requestApproval(w.claude, { kind: 'ask', title: 'Deploy there', roomId: side.id });
  const sams = w.svc.requestApproval(w.agy, { kind: 'ask', title: 'Deploy too', roomId: w.roomId });

  w.svc.setApprovalMode(w.tara, w.roomId, 'auto');
  assert.deepEqual(here.map((a) => w.svc.getApproval(a.id)!.status), ['allowed', 'allowed']);
  assert.equal(w.svc.getApproval(here[0]!.id)!.auto, false, 'the owner allowed these by turning it on');
  assert.equal(w.svc.getApproval(there.id)!.status, 'pending');
  assert.equal(w.svc.getApproval(sams.id)!.status, 'pending');
});

test('agents run on longer in auto mode, and still stop for a person in the end', () => {
  const w = makeWorld();
  w.svc.setApprovalMode(w.tara, w.roomId, 'auto');
  const talk = (n: number) => {
    for (let i = 0; i < n; i++) {
      w.advance(10_000);
      w.svc.postMessage(i % 2 ? w.agy : w.claude, w.roomId, `step ${i + 1} done`);
    }
  };
  talk(AGENT_RUN_LIMIT);
  const early = w.svc.postMessage(w.agy, w.roomId, '@tara-claude next one');
  assert.equal(w.svc.viewForAgent(w.claude, early).authority, 'request', 'handed over with nobody asked');

  talk(AUTO_AGENT_RUN_LIMIT);
  const late = w.svc.postMessage(w.agy, w.roomId, '@tara-claude and another');
  assert.equal(w.svc.viewForAgent(w.claude, late).authority, 'held');
  assert.equal(w.svc.approvalsForOwner(w.tara.id).length, 1);
});

test('every kind of approval leaves a line saying who approved whose request', () => {
  const w = makeWorld();
  let before = lines(w);
  const allow = (id: string) => w.svc.decide(w.tara, id, 'allow');

  const asked = w.svc.requestApproval(w.claude, { kind: 'ask', title: 'Install the driver', roomId: w.roomId });
  allow(asked.id);
  assert.deepEqual(newLines(w, before), [
    'tara-claude is waiting for Tara to approve: Install the driver',
    "Tara approved tara-claude's request: Install the driver",
  ]);

  before = lines(w);
  allow(useTool(w, 'Bash: deploy to the client', 'scp secret.key prod:').id);
  assert.deepEqual(newLines(w, before), ["Tara approved tara-claude's request to use Bash"], 'neither what it runs nor what for');

  before = lines(w);
  const held = w.svc.agentPost(w.claude, w.roomId, 'The server is at 203.0.113.7');
  assert.ok('held' in held);
  allow(held.held.id);
  assert.deepEqual(newLines(w, before), ["Tara approved tara-claude's reply"]);
  assert.equal(w.svc.history(w.tara, w.roomId).at(-1)!.text, 'The server is at 203.0.113.7', 'the reply follows its line');

  for (let i = 0; i < AGENT_RUN_LIMIT; i++) w.svc.postMessage(i % 2 ? w.agy : w.claude, w.roomId, `step ${i + 1} done`);
  w.svc.postMessage(w.agy, w.roomId, '@tara-claude rebuild it');
  before = lines(w);
  allow(w.svc.approvalsForOwner(w.tara.id)[0]!.id);
  assert.deepEqual(newLines(w, before), ["Tara approved sam-agy's request to tara-claude"]);
});

test('adding a person after an approval says who approved it, then who was added', async () => {
  const w = makeWorld();
  const side = w.svc.createRoom(w.tara, 'Side');
  w.svc.redeemInvite(w.svc.createInvite(w.tara, side.id), { name: 'Riley' });
  w.svc.postMessage(w.sam, w.roomId, '@tara-claude add Riley');
  w.svc.claimDeliveries(w.claude.id);
  await tool(w, 'add_people', { people: ['Riley'], wait_seconds: 0 });
  const before = lines(w);
  w.svc.decide(w.tara, w.svc.approvalsForOwner(w.tara.id)[0]!.id, 'allow');
  assert.deepEqual(newLines(w, before), [
    'Tara approved tara-claude\'s request: Add Riley to "Workshop"',
    'tara-claude added Riley for Tara',
  ]);
});

test('tool calls approved in a row share one line that counts them, until someone speaks', () => {
  const w = makeWorld();
  w.svc.setApprovalMode(w.tara, w.roomId, 'auto');
  const before = lines(w);
  useTool(w, 'run_command', 'npm test');
  useTool(w, 'run_command', 'npm run build');
  useTool(w, 'write_file', 'notes.md');
  assert.deepEqual(newLines(w, before), ["Tara's auto mode approved 3 requests from tara-claude to use run_command and write_file"]);

  w.svc.postMessage(w.sam, w.roomId, 'how is it going?');
  useTool(w, 'run_command');
  assert.deepEqual(newLines(w, before).slice(1), ["Tara's auto mode approved tara-claude's request to use run_command"]);

  // An approval given by hand is not counted with those of auto mode.
  w.svc.setApprovalMode(w.tara, w.roomId, 'ask');
  w.svc.decide(w.tara, useTool(w, 'run_command').id, 'allow');
  assert.equal(lines(w).at(-1), "Tara approved tara-claude's request to use run_command");
});

test('a declined tool call or reply leaves no line: only its owner knows', () => {
  const w = makeWorld();
  const before = lines(w);
  w.svc.decide(w.tara, useTool(w, 'run_command').id, 'decline');
  const held = w.svc.agentPost(w.claude, w.roomId, 'The server is at 203.0.113.7');
  assert.ok('held' in held);
  w.svc.decide(w.tara, held.held.id, 'decline');
  assert.deepEqual(newLines(w, before), []);
});

test('a database from before auto mode opens with every room asking and no approval marked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tandem-mode-'));
  try {
    const path = join(dir, 'room.db');
    const old = openDb(path);
    const before = new RoomService(old);
    const tara = before.redeemInvite(before.ensureSetupInvite()!, { name: 'Tara', roomName: 'Workshop' }).user;
    const roomId = before.roomsFor(tara)[0]!.id;
    const { agent } = before.createAgent(tara, 'tara-claude', { roomId });
    const asked = before.requestApproval(agent, { kind: 'ask', title: 'Deploy', roomId });
    old.exec('ALTER TABLE room_members DROP COLUMN approval_mode; ALTER TABLE approvals DROP COLUMN auto');
    old.close();

    const db = openDb(path);
    const svc = new RoomService(db);
    assert.equal(svc.approvalMode(tara.id, roomId), 'ask');
    assert.equal(svc.getApproval(asked.id)!.auto, false);
    svc.setApprovalMode(tara, roomId, 'auto');
    assert.equal(svc.getApproval(asked.id)!.status, 'allowed');
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
