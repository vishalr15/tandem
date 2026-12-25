import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { RoomError } from '../src/server/core.js';
import { makeWorld } from './helpers.js';
import { Browser, say, startLive, type Live } from './live.js';

/**
 * Connecting an agent with a link instead of a pasted token, and the plain-HTTP way for an
 * agent program to get its messages and use the room's tools.
 */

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

async function pair(link: string) {
  const res = await fetch(`${live.url}/api/agent/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket: link.split('#')[1] }),
  });
  return { status: res.status, body: (await res.json()) as any };
}

test('a connect link makes the agent of a person who has none, once', async () => {
  const riya = new Browser(live.url);
  await riya.join((await live.tara.api('POST', `/api/rooms/${live.roomId}/invites`, {})).body.url, { name: 'Riya' });
  const second = await live.tara.api('POST', '/api/agents/connect', { name: 'tara-desk', room: live.roomId });
  assert.equal(second.status, 409, 'Tara has an agent already');
  assert.equal(second.body.error.code, 'one_agent');

  const made = await riya.api('POST', '/api/agents/connect', { name: 'riya-desk', room: live.roomId });
  assert.equal(made.status, 200);
  assert.ok(made.body.link.startsWith(`${live.url}/pair#art_`));
  assert.equal(made.body.expiresInMinutes, 15);

  // A program can show what the link would connect before using it, as often as it likes.
  for (let i = 0; i < 2; i++) {
    const peek = await fetch(`${live.url}/api/agent/pair/peek`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: made.body.link.split('#')[1] }),
    });
    assert.deepEqual(await peek.json(), { agent: 'riya-desk', owner: 'Riya', room: 'Workshop', rooms: ['Workshop'] });
  }

  const paired = await pair(made.body.link);
  assert.equal(paired.status, 200);
  assert.equal(paired.body.agent, 'riya-desk');
  assert.equal(paired.body.owner, 'Riya');
  assert.deepEqual(paired.body.room, { id: live.roomId, name: 'Workshop' });

  const me = await agentApi(paired.body.token, 'GET', '/api/agent/me');
  assert.equal(me.body.you, 'riya-desk');
  assert.equal(me.body.owner, 'Riya');

  const again = await pair(made.body.link);
  assert.equal(again.status, 404);
  assert.equal(again.body.error.code, 'bad_ticket');
});

test('connecting your agent to another room adds a connection for that room, and the first keeps working', async () => {
  const tools = (await live.tara.api('POST', '/api/rooms', { name: 'Tools' })).body.room;
  const made = await live.tara.api('POST', '/api/agents/connect', { name: 'Tara-Claude', room: tools.id });
  assert.equal(made.body.name, 'tara-claude', 'the existing agent, whatever the letter case typed');
  assert.deepEqual(made.body.room, { id: tools.id, name: 'Tools' });
  const paired = await pair(made.body.link);
  assert.equal(paired.body.agent, 'tara-claude');
  assert.deepEqual(paired.body.room, { id: tools.id, name: 'Tools' });

  const first = await agentApi(live.tokens.claude, 'GET', '/api/agent/me');
  const second = await agentApi(paired.body.token, 'GET', '/api/agent/me');
  assert.deepEqual(first.body.rooms.map((r: any) => r.name), ['Workshop']);
  assert.deepEqual(second.body.rooms.map((r: any) => r.name), ['Tools']);

  const link = await live.tara.api('POST', '/api/agents/connect', { name: 'tara-claude' });
  assert.equal(link.status, 404, 'a link is for one room');
  const direct = (await live.tara.api('POST', '/api/direct', { userId: (await live.sam.api('GET', '/api/me')).body.me.id })).body.room;
  const inDirect = await live.tara.api('POST', '/api/agents/connect', { name: 'tara-claude', room: direct.id });
  assert.equal(inDirect.body.error.code, 'no_agents_here');
});

test("a connect link cannot take someone else's name, and only a signed-in person can make one", async () => {
  const taken = await live.sam.api('POST', '/api/agents/connect', { name: 'tara-claude', room: live.roomId });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error.code, 'name_taken');
  assert.equal((await live.sam.api('POST', '/api/agents/connect', { name: 'Tara', room: live.roomId })).status, 409);
  assert.equal((await live.sam.api('POST', '/api/agents/connect', { name: 'no spaces allowed', room: live.roomId })).status, 400);

  assert.equal((await new Browser(live.url).api('POST', '/api/agents/connect', { name: 'x-agent' })).status, 401);
  const asAgent = await agentApi(live.tokens.agy, 'POST', '/api/agents/connect', { name: 'x-agent' });
  assert.equal(asAgent.status, 401, 'an agent cannot mint agents');
  assert.equal((await pair(`${live.url}/pair#art_made-up`)).status, 404);
});

test('a connect link expires, and a name taken in the meantime is refused at pairing', () => {
  const w = makeWorld();
  const riya = w.svc.redeemInvite(w.svc.createInvite(w.tara, w.roomId), { name: 'Riya' }).user;
  const stale = w.svc.createPairTicket(riya, 'late-agent', w.roomId).ticket;
  w.advance(16 * 60 * 1000);
  assert.throws(() => w.svc.redeemPairTicket(stale), (e: unknown) => e instanceof RoomError && e.code === 'bad_ticket');

  const raced = w.svc.createPairTicket(riya, 'popular', w.roomId).ticket;
  w.svc.updateProfile(w.sam, { name: 'popular' });
  assert.throws(() => w.svc.redeemPairTicket(raced), (e: unknown) => e instanceof RoomError && e.code === 'name_taken');
});

test("an agent that polls over HTTP gets its owner's message, shows as online, and gets it once", async () => {
  const waiting = agentApi(live.tokens.agy, 'GET', '/api/agent/events?wait=10');
  await new Promise((r) => setTimeout(r, 150));
  const members = (await live.tara.api('GET', `/api/rooms/${live.roomId}`)).body.members;
  assert.equal(members.find((m: any) => m.name === 'sam-agy').online, true, 'polling counts as being connected');

  const id = await say(live.sam, live.roomId, '@sam-agy start the Windows build');
  const first = (await waiting).body;
  assert.equal(first.deliveries.length, 1, 'the waiting call returns as soon as the message is released');
  assert.equal(first.deliveries[0].message.id, id);
  assert.equal(first.deliveries[0].authority, 'owner');

  // A second program asking as the same agent does not get the message the first one is working on.
  assert.deepEqual((await agentApi(live.tokens.agy, 'GET', '/api/agent/events')).body.deliveries, []);

  await agentApi(live.tokens.agy, 'POST', `/api/agent/deliveries/${first.deliveries[0].id}/ack`, {});
  assert.deepEqual((await agentApi(live.tokens.agy, 'GET', '/api/agent/events')).body.deliveries, []);
});

test('what happens after a program gave up on its waiting request is kept for its next one', async () => {
  const headers = { authorization: `Bearer ${live.tokens.agy}` };
  const call = (path: string) => fetch(`${live.url}${path}`, { headers, signal: AbortSignal.timeout(200) });
  const asked = await agentApi(live.tokens.agy, 'POST', '/api/agent/approvals', { kind: 'ask', title: 'Share the build log?' });
  const approvalId = asked.body.approval.approval_id;
  await assert.rejects(call('/api/agent/events?wait=10'), 'the program hangs up on the request for events');
  await assert.rejects(call(`/api/agent/approvals/${approvalId}?wait=10`), 'and on the one for the answer');
  await new Promise((r) => setTimeout(r, 150));

  await live.sam.api('POST', `/api/approvals/${approvalId}/decide`, { decision: 'allow' });
  const id = await say(live.sam, live.roomId, '@sam-agy go on then');
  const next = (await agentApi(live.tokens.agy, 'GET', '/api/agent/events')).body;
  assert.deepEqual(next.deliveries.map((d: any) => d.message.id), [id]);
  assert.deepEqual(next.approvals.map((a: any) => [a.title, a.status]), [['Share the build log?', 'allowed']]);
  await agentApi(live.tokens.agy, 'POST', `/api/agent/deliveries/${next.deliveries[0].id}/ack`, {});
});

test('a message taken but never acknowledged is handed out again after a minute', () => {
  const w = makeWorld();
  w.svc.postMessage(w.tara, w.roomId, '@tara-claude hello');
  assert.equal(w.svc.claimDeliveries(w.claude.id).length, 1);
  assert.equal(w.svc.claimDeliveries(w.claude.id).length, 0);
  w.advance(61_000);
  const again = w.svc.claimDeliveries(w.claude.id);
  assert.equal(again.length, 1);
  w.svc.ackDelivery(w.claude, again[0]!.id);
  w.advance(61_000);
  assert.equal(w.svc.claimDeliveries(w.claude.id).length, 0);
});

test("someone else's request reaches a polling agent at once, marked request", async () => {
  const waiting = agentApi(live.tokens.agy, 'GET', '/api/agent/events?wait=10');
  await new Promise((r) => setTimeout(r, 100));
  const id = await say(live.tara, live.roomId, '@sam-agy hi, how did the build go?');

  const got = (await waiting).body.deliveries;
  assert.equal(got.length, 1);
  assert.equal(got[0].message.id, id);
  assert.equal(got[0].authority, 'request');
  assert.deepEqual((await live.sam.api('GET', '/api/approvals')).body.approvals.filter((a: any) => a.kind === 'relay'), []);
  await agentApi(live.tokens.agy, 'POST', `/api/agent/deliveries/${got[0].id}/ack`, {});
});

test("the room's tools work as plain HTTP calls, as the calling agent only", async () => {
  const who = await agentApi(live.tokens.agy, 'POST', '/api/agent/tools/whoami', {});
  assert.equal(who.body.result.you, 'sam-agy');

  const sent = await agentApi(live.tokens.agy, 'POST', '/api/agent/tools/reply', { text: 'Build is green.' });
  assert.equal(sent.body.result.sent, true);
  const history = await agentApi(live.tokens.agy, 'POST', '/api/agent/tools/read_history', { limit: 3 });
  const last = history.body.result.messages.at(-1);
  assert.deepEqual([last.text, last.authority], ['Build is green.', 'self']);

  const bad = await agentApi(live.tokens.agy, 'POST', '/api/agent/tools/reply', { text: 5 });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'bad_arguments');
  assert.equal((await agentApi(live.tokens.agy, 'POST', '/api/agent/tools/shutdown', {})).status, 404);
  assert.equal((await agentApi('ara_wrong', 'POST', '/api/agent/tools/whoami', {})).status, 401);
});

test("an owner's answer that comes after ask_owner returned is handed to the polling agent once", async () => {
  const asked = await agentApi(live.tokens.agy, 'POST', '/api/agent/tools/ask_owner', { title: 'Update the GPU driver', wait_seconds: 0 });
  assert.equal(asked.body.result.status, 'pending');

  await live.sam.api('POST', `/api/approvals/${asked.body.result.approval_id}/decide`, { decision: 'allow' });
  const events = (await agentApi(live.tokens.agy, 'GET', '/api/agent/events')).body;
  assert.equal(events.approvals.length, 1);
  assert.deepEqual(
    [events.approvals[0].approval_id, events.approvals[0].status, events.approvals[0].title],
    [asked.body.result.approval_id, 'allowed', 'Update the GPU driver'],
  );
  assert.deepEqual((await agentApi(live.tokens.agy, 'GET', '/api/agent/events')).body.approvals, []);

  // An answer the waiting call itself returned is not repeated.
  const inline = agentApi(live.tokens.agy, 'POST', '/api/agent/tools/ask_owner', { title: 'Reboot', wait_seconds: 10 });
  const card = await (async () => {
    for (;;) {
      const found = (await live.sam.api('GET', '/api/approvals')).body.approvals.find((a: any) => a.title === 'Reboot');
      if (found) return found;
      await new Promise((r) => setTimeout(r, 50));
    }
  })();
  await live.sam.api('POST', `/api/approvals/${card.id}/decide`, { decision: 'decline' });
  assert.equal((await inline).body.result.status, 'declined');
  assert.deepEqual((await agentApi(live.tokens.agy, 'GET', '/api/agent/events')).body.approvals, []);
});

test("a polling agent's message comes with background, its dots show while it works, and its answer quotes the question", async () => {
  const samFeed = await live.sam.socket();
  await say(live.tara, live.roomId, 'Sam, the headset firmware updated overnight');
  const question = await say(live.sam, live.roomId, '@sam-agy does the PS VR2 still pair?');

  const got = (await agentApi(live.tokens.agy, 'GET', '/api/agent/events')).body.deliveries.find(
    (d: any) => d.message.id === question,
  );
  assert.equal(got.addressed, true);
  assert.ok(
    got.background.some((m: any) => m.sender.name === 'Tara' && m.text === 'Sam, the headset firmware updated overnight'),
    'what Tara said comes along as background',
  );
  assert.ok(got.background.every((m: any) => m.authority !== 'owner' || m.sender.name === 'Sam'));

  const members = (await live.sam.api('GET', `/api/rooms/${live.roomId}`)).body;
  const agyId = members.members.find((m: any) => m.name === 'sam-agy').id;
  await samFeed.waitFor((e) => e.type === 'typing' && e.agentId === agyId && e.typing === true);
  assert.deepEqual(members.typing, [agyId]);

  const sent = await agentApi(live.tokens.agy, 'POST', '/api/agent/tools/reply', { text: 'Yes, it pairs.', reply_to: question });
  assert.equal(sent.status, 200);
  await samFeed.waitFor((e) => e.type === 'typing' && e.agentId === agyId && e.typing === false);

  const shown = (await live.sam.api('GET', `/api/rooms/${live.roomId}/messages`)).body.messages.at(-1);
  assert.equal(shown.text, 'Yes, it pairs.');
  assert.deepEqual(shown.replyTo, {
    id: question,
    senderName: 'Sam',
    senderKind: 'person',
    text: '@sam-agy does the PS VR2 still pair?',
    files: 0,
  });
  await agentApi(live.tokens.agy, 'POST', `/api/agent/deliveries/${got.id}/ack`, {});

  // An agent can also put its dots up and take them down itself.
  await agentApi(live.tokens.agy, 'POST', '/api/agent/typing', { typing: true });
  await samFeed.waitFor((e) => e.type === 'typing' && e.agentId === agyId && e.typing === true && samFeed.events.filter((x) => x.type === 'typing').length >= 3);
  await agentApi(live.tokens.agy, 'POST', '/api/agent/typing', { typing: false });
  assert.deepEqual((await live.sam.api('GET', `/api/rooms/${live.roomId}`)).body.typing, []);
  samFeed.close();
});

// ---------------------------------------------------------------- idle connections

const HOUR = 60 * 60 * 1000;

test('a connection nothing passes through for the idle time is ended, and a new link connects the agent to the room again', () => {
  const w = makeWorld();
  const idle = () => w.svc.sweepIdleAgents(3 * HOUR);
  w.svc.markActive(w.svc.agentForToken(w.tokens.agy)!.sessionId);

  // Being seen, which every check for messages does, is not activity. A message handed over is.
  w.advance(2 * HOUR);
  w.svc.touchSession(w.svc.agentForToken(w.tokens.claude)!.sessionId);
  w.svc.markActive(w.svc.agentForToken(w.tokens.agy)!.sessionId);
  assert.equal(idle(), 0);

  w.advance(1 * HOUR);
  assert.equal(idle(), 1, 'three hours since it was connected');
  assert.equal(w.svc.agentForToken(w.tokens.claude), null, 'its token stopped working');
  assert.ok(w.svc.agentForToken(w.tokens.agy), 'the other agent was active an hour ago');
  assert.ok(w.events.some((e) => e.type === 'session-removed' && e.agentId === w.claude.id));
  assert.deepEqual(w.svc.sessionsOf(w.claude.id), []);
  assert.deepEqual(Object.keys(w.svc.idleRoomsOf(w.claude)), [w.roomId]);
  assert.deepEqual(w.svc.idleRoomsOf(w.agy), {});

  // What its owner writes meanwhile waits, and arrives once a new link has connected it.
  const m = w.svc.postMessage(w.tara, w.roomId, '@tara-claude are you there?');
  const { ticket } = w.svc.createPairTicket(w.tara, 'tara-claude', w.roomId);
  const again = w.svc.redeemPairTicket(ticket, 'workshop (Claude)');
  assert.equal(again.agent.id, w.claude.id, 'the same agent, with its name, picture and instructions');
  assert.deepEqual(w.svc.idleRoomsOf(w.claude), {});
  assert.deepEqual(w.svc.claimDeliveries(w.claude.id).map((d) => d.messageId), [m.id]);
  assert.equal(idle(), 0);
});

test('an agent waiting for its owner to answer is not idle', () => {
  const w = makeWorld();
  const asked = w.svc.requestApproval(w.claude, { kind: 'ask', title: 'Install the driver?' });
  w.advance(4 * HOUR);
  w.svc.sweepIdleAgents(3 * HOUR);
  assert.ok(w.svc.agentForToken(w.tokens.claude), 'its question is still open');
  assert.equal(w.svc.agentForToken(w.tokens.agy), null);

  w.svc.decide(w.tara, asked.id, 'allow');
  w.svc.sweepIdleAgents(3 * HOUR);
  assert.equal(w.svc.agentForToken(w.tokens.claude), null);
});

test('over HTTP, checking for messages does not count as activity, and being handed one does', async () => {
  const activeAt = () => {
    const { sessionId } = live.app.svc.agentForToken(live.tokens.claude)!;
    const db = (live.app.svc as any).db;
    return db.prepare('SELECT active_at FROM agent_sessions WHERE id = ?').get(sessionId).active_at as number;
  };
  const longAgo = () => {
    const { sessionId } = live.app.svc.agentForToken(live.tokens.claude)!;
    (live.app.svc as any).activeWritten.clear();
    (live.app.svc as any).db.prepare('UPDATE agent_sessions SET active_at = 1000 WHERE id = ?').run(sessionId);
  };
  for (const d of (await agentApi(live.tokens.claude, 'GET', '/api/agent/events')).body.deliveries) {
    await agentApi(live.tokens.claude, 'POST', `/api/agent/deliveries/${d.id}/ack`, {});
  }

  longAgo();
  await agentApi(live.tokens.claude, 'GET', '/api/agent/events');
  assert.equal(activeAt(), 1000, 'nothing new was handed over');

  await say(live.tara, live.roomId, '@tara-claude a message');
  const got = (await agentApi(live.tokens.claude, 'GET', '/api/agent/events')).body.deliveries;
  assert.equal(got.length, 1);
  assert.ok(activeAt() > 1000);

  longAgo();
  await agentApi(live.tokens.claude, 'POST', '/api/agent/tools/whoami', {});
  assert.ok(activeAt() > 1000, 'using a room tool counts too');
  await agentApi(live.tokens.claude, 'POST', `/api/agent/deliveries/${got[0].id}/ack`, {});
});

test('once disconnected, an agent is refused as such, and its owner sees when and after how many hours', async () => {
  const svc = live.app.svc;
  const waiting = agentApi(live.tokens.claude, 'GET', '/api/agent/events?wait=10');
  await new Promise((r) => setTimeout(r, 100));
  // Every connection of the agent has been quiet: an earlier test connected it to a second room.
  (svc as any).db.prepare('UPDATE agent_sessions SET active_at = 1000 WHERE agent_id = ?').run(svc.agentForToken(live.tokens.claude)!.agent.id);
  svc.sweepIdleAgents(3 * HOUR);

  // A check that was already waiting is refused when it comes back, as is every later one.
  await say(live.tara, live.roomId, '@tara-claude anyone?');
  for (const res of [await waiting, await agentApi(live.tokens.claude, 'GET', '/api/agent/events')]) {
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'bad_token');
  }

  const me = (await live.tara.api('GET', '/api/me')).body;
  assert.equal(me.agentIdleHours, 6);
  const claude = me.agents.find((a: any) => a.name === 'tara-claude');
  assert.deepEqual(claude.sessions, []);
  assert.equal(typeof claude.idleRooms[live.roomId], 'number');
});
