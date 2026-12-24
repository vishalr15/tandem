import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { makeWorld } from './helpers.js';
import { agentSocket, say, startLive, type Live } from './live.js';

/**
 * A room shows what each agent is doing: working on one of the room's messages, or busy with
 * other work on its owner's computer. What is shown ends by itself unless it is said again.
 */

test('an agent shows as busy until its program says it is done, or stops saying so', () => {
  const w = makeWorld();
  w.svc.setActivity(w.claude, w.roomId, { kind: 'busy', waiting: false });
  assert.deepEqual(w.svc.activityIn(w.roomId), { [w.claude.id]: { kind: 'busy', waiting: false } });
  assert.deepEqual(w.svc.typingIn(w.roomId), [], 'being busy elsewhere is not working on a reply');
  assert.deepEqual(w.events.at(-1), { type: 'activity', roomId: w.roomId, agentId: w.claude.id, activity: { kind: 'busy', waiting: false } });

  // Said again: nothing new to tell the room.
  const told = w.events.length;
  w.svc.setActivity(w.claude, w.roomId, { kind: 'busy', waiting: false });
  assert.equal(w.events.length, told);

  // Waiting on its owner at the computer is told.
  w.svc.setActivity(w.claude, w.roomId, { kind: 'busy', waiting: true });
  assert.equal(w.svc.activityIn(w.roomId)[w.claude.id]!.waiting, true);

  w.svc.setActivity(w.claude, w.roomId, null);
  assert.deepEqual(w.svc.activityIn(w.roomId), {});

  // A program that goes quiet is not shown as busy for ever.
  w.svc.setActivity(w.claude, w.roomId, { kind: 'busy', waiting: false });
  w.advance(91_000);
  assert.deepEqual(w.svc.activityIn(w.roomId), {});
  w.svc.sweepExpired();
  assert.deepEqual(w.events.at(-1), { type: 'activity', roomId: w.roomId, agentId: w.claude.id, activity: null });
});

test('working on a message names the message, and posting ends it while other work stays shown', () => {
  const w = makeWorld();
  const asked = w.svc.postMessage(w.sam, w.roomId, '@tara-claude what does the importer do?');
  w.svc.claimDeliveries(w.claude.id);

  w.svc.setTyping(w.claude, w.roomId, true);
  assert.deepEqual(w.svc.activityIn(w.roomId)[w.claude.id], { kind: 'message', messageId: asked.id, waiting: false });
  assert.deepEqual(w.svc.typingIn(w.roomId), [w.claude.id]);

  w.svc.postMessage(w.claude, w.roomId, 'It reads the old format.');
  assert.deepEqual(w.svc.activityIn(w.roomId), {}, 'the reply ends it');

  w.svc.setActivity(w.claude, w.roomId, { kind: 'busy', waiting: false });
  w.svc.postMessage(w.claude, w.roomId, 'One more thing.');
  assert.equal(w.svc.activityIn(w.roomId)[w.claude.id]!.kind, 'busy', 'work on the owner\'s computer is not ended by a message');
});

test('a message of another room is not named, and an agent shows nothing in a room it cannot reach', () => {
  const w = makeWorld();
  const elsewhere = w.svc.createRoom(w.tara, 'Tools');
  const there = w.svc.postMessage(w.tara, elsewhere.id, 'hello');
  w.svc.setActivity(w.claude, w.roomId, { kind: 'message', messageId: there.id, waiting: false });
  assert.deepEqual(w.svc.activityIn(w.roomId)[w.claude.id], { kind: 'message', messageId: 0, waiting: false });

  w.svc.setActivity(w.agy, elsewhere.id, { kind: 'busy', waiting: false });
  assert.deepEqual(w.svc.activityIn(elsewhere.id), {});
});

let live: Live;
before(async () => {
  live = await startLive();
});
after(() => live.close());

const asAgent = (token: string, method: string, path: string, body?: unknown) =>
  fetch(live.url + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (res) => ({ status: res.status, body: (await res.json().catch(() => ({}))) as any }));

test("a program reports what its agent is doing, and the room's people are told", async () => {
  const feed = await live.sam.socket();

  assert.equal((await asAgent(live.tokens.claude, 'POST', '/api/agent/activity', { state: 'busy' })).status, 200);
  const busy = await feed.waitFor((e) => e.type === 'activity' && e.activity?.kind === 'busy');
  assert.equal(busy.roomId, live.roomId);
  const agentId = busy.agentId as string;
  assert.deepEqual((await live.sam.api('GET', `/api/rooms/${live.roomId}`)).body.activity, { [agentId]: { kind: 'busy', waiting: false } });

  // A message that tags the agent shows as its work from the moment it is handed over.
  const id = await say(live.sam, live.roomId, '@tara-claude please look at the importer, it drops the last row');
  const handed = await asAgent(live.tokens.claude, 'GET', '/api/agent/events');
  assert.equal(handed.body.deliveries[0].message.id, id);
  const working = await feed.waitFor((e) => e.type === 'activity' && e.activity?.kind === 'message');
  assert.deepEqual(working.activity, {
    kind: 'message',
    waiting: false,
    messageId: id,
    from: 'Sam',
    text: '@tara-claude please look at the importer, it drops the last row',
  });

  // Its program says the same with its own word, and that it waits on its owner.
  await asAgent(live.tokens.claude, 'POST', '/api/agent/activity', { state: 'busy', message_id: id, waiting: true });
  await feed.waitFor((e) => e.type === 'activity' && e.activity?.waiting === true && e.activity.messageId === id);

  await asAgent(live.tokens.claude, 'POST', '/api/agent/activity', { state: 'idle' });
  await feed.waitFor((e) => e.type === 'activity' && e.agentId === agentId && e.activity === null);
  assert.deepEqual((await live.sam.api('GET', `/api/rooms/${live.roomId}`)).body.activity, {});

  assert.equal((await asAgent(live.tokens.claude, 'POST', '/api/agent/activity', { state: 'asleep' })).status, 400);
  feed.close();
});

test('what an agent was doing is no longer shown once its program is gone', async () => {
  const feed = await live.sam.socket();
  // Its program is here through a socket only, so the room knows the moment it goes.
  const agy = await agentSocket(live.url, live.tokens.agy);
  live.app.svc.setActivity(live.app.svc.agentForToken(live.tokens.agy)!.agent, live.roomId, { kind: 'busy', waiting: false });
  const busy = await feed.waitFor((e) => e.type === 'activity' && e.activity?.kind === 'busy');

  agy.close();
  await feed.waitFor((e) => e.type === 'presence' && e.userId === busy.agentId && e.online === false);
  await feed.waitFor((e) => e.type === 'activity' && e.agentId === busy.agentId && e.activity === null);
  assert.deepEqual((await live.sam.api('GET', `/api/rooms/${live.roomId}`)).body.activity, {});
  feed.close();
});
