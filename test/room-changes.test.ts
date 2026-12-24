import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoomError } from '../src/server/core.js';
import { runAgentTool } from '../src/server/mcp.js';
import { approvalViewForAgent } from '../src/server/views.js';
import { makeWorld, type World } from './helpers.js';

/**
 * An agent makes a room for its owner and adds people to its room. On its owner's word that
 * happens at once. While it is answering someone else, its owner is asked first.
 */

const tool = (w: World, name: string, args: Record<string, unknown>, baseUrl?: string) =>
  runAgentTool(w.svc, w.claude, name, args, undefined, { baseUrl }) as Promise<any>;

const roomNamed = (w: World, name: string) => w.svc.roomsFor(w.tara).find((r) => r.name === name);

/** Riley, whom Tara shares another room with, and who is not in the Workshop. */
function withRiley(w: World) {
  const side = w.svc.createRoom(w.tara, 'Side');
  const riley = w.svc.redeemInvite(w.svc.createInvite(w.tara, side.id), { name: 'Riley' }).user;
  return { side, riley };
}

test("on its owner's word an agent makes a room, adds the people named, and gets the line that connects a session to it", async () => {
  const w = makeWorld();
  w.svc.postMessage(w.tara, w.roomId, '@tara-claude make a room for the launch with Sam');
  w.svc.claimDeliveries(w.claude.id);

  const made = await tool(w, 'create_room', { name: 'Launch', description: 'Getting 2.0 out', people: ['Sam', '@nobody'] }, 'https://room.test');
  assert.equal(made.done, true);
  assert.equal(made.room, 'Launch');
  assert.deepEqual(made.added, ['Sam']);
  assert.deepEqual(made.not_found, ['nobody']);

  const room = roomNamed(w, 'Launch')!;
  assert.equal(room.description, 'Getting 2.0 out');
  assert.deepEqual(w.svc.membersOf(room.id).filter((u) => u.kind === 'person').map((u) => u.name).sort(), ['Sam', 'Tara']);
  assert.deepEqual(
    w.svc.history(w.tara, room.id).map((m) => m.text),
    ['tara-claude made this room for Tara', 'tara-claude added Sam for Tara'],
  );
  assert.deepEqual(w.svc.approvalsForOwner(w.tara.id), [], 'nothing was asked');

  // The line it hands its owner connects a session to the new room, as their agent.
  const line = made.to_answer_there.in_claude as string;
  assert.match(line, /^Join this Tandem room: https:\/\/room\.test\/pair#art_/);
  const paired = w.svc.redeemPairTicket(line.split('#')[1]!, 'launch (Claude)');
  assert.equal(paired.agent.id, w.claude.id);
  assert.equal(paired.room.id, room.id);
  assert.match(made.to_answer_there.in_antigravity, /https:\/\/room\.test\/connect\/antigravity\/art_/);
});

test('the same change asked for again right after is not made twice', async () => {
  const w = makeWorld();
  const first = await tool(w, 'create_room', { name: 'Launch', people: ['Sam'] });
  const second = await tool(w, 'create_room', { name: 'Launch', people: ['Sam'] });
  assert.equal(first.done, true);
  assert.equal(second.done, true);
  assert.equal(w.svc.roomsFor(w.tara).filter((r) => r.name === 'Launch').length, 1);
});

test('while it answers someone else, a room change waits for its owner, and the room makes it when they allow', async () => {
  const w = makeWorld();
  w.svc.postMessage(w.sam, w.roomId, '@tara-claude make us a room called Launch');
  w.svc.claimDeliveries(w.claude.id);

  const asked = await tool(w, 'create_room', { name: 'Launch', people: ['Sam'], wait_seconds: 0 });
  assert.equal(asked.done, false);
  assert.equal(asked.status, 'pending');
  assert.equal(roomNamed(w, 'Launch'), undefined, 'nothing is made yet');
  const [card] = w.svc.approvalsForOwner(w.tara.id);
  assert.equal(card!.kind, 'ask');
  assert.equal(card!.title, 'Make the room "Launch" with Sam');
  assert.match(card!.detail, /tara-claude is answering Sam/);

  // Still waiting: asking again with the request's id makes no second request.
  const still = await tool(w, 'create_room', { approval_id: asked.approval_id, wait_seconds: 0 });
  assert.equal(still.status, 'pending');
  assert.equal(w.svc.approvalsForOwner(w.tara.id).length, 1);

  w.svc.decide(w.tara, card!.id, 'allow');
  const room = roomNamed(w, 'Launch')!;
  assert.deepEqual(w.svc.membersOf(room.id).filter((u) => u.kind === 'person').map((u) => u.name).sort(), ['Sam', 'Tara']);

  // The agent hears that it is done, and the request's id answers the same.
  const [notice] = w.svc.takeNotices(w.claude.id);
  assert.deepEqual(approvalViewForAgent(w.svc, notice!).room_change, {
    done: true,
    room: 'Launch',
    added: ['Sam'],
    already_there: [],
    problem: null,
  });
  const after = await tool(w, 'create_room', { approval_id: asked.approval_id });
  assert.equal(after.status, 'allowed');
  assert.equal(after.done, true);

  // An agent told "allowed" that asks for the same change again gets what was made, not a second room.
  const repeat = await tool(w, 'create_room', { name: 'Launch', people: ['Sam'], wait_seconds: 0 });
  assert.equal(repeat.done, true);
  assert.equal(w.svc.roomsFor(w.tara).filter((r) => r.name === 'Launch').length, 1);
});

test('a room change its owner declines is not made', async () => {
  const w = makeWorld();
  const { riley } = withRiley(w);
  w.svc.postMessage(w.sam, w.roomId, '@tara-claude add Riley here');
  w.svc.claimDeliveries(w.claude.id);

  const waiting = tool(w, 'add_people', { people: ['Riley'], room: 'Workshop', wait_seconds: 20 });
  const [card] = w.svc.approvalsForOwner(w.tara.id);
  assert.equal(card!.title, 'Add Riley to "Workshop"');
  w.svc.decide(w.tara, card!.id, 'decline');
  const answer = await waiting;
  assert.equal(answer.status, 'declined');
  assert.equal(answer.done, false);
  assert.match(answer.problem, /declined/);
  assert.equal(w.svc.canAccessRoom(riley, w.roomId), false);
});

test("an agent adds people its owner shares a room with to its room, and nobody else", async () => {
  const w = makeWorld();
  const { riley } = withRiley(w);

  const added = await tool(w, 'add_people', { people: ['riley', 'Sam', 'Tara'], room: 'Workshop' });
  assert.equal(added.done, true);
  assert.deepEqual(added.added, ['Riley']);
  assert.deepEqual(added.already_there, ['Sam']);
  assert.equal(w.svc.canAccessRoom(riley, w.roomId), true);
  assert.equal(w.svc.history(w.tara, w.roomId).at(-1)!.text, 'tara-claude added Riley for Tara');

  await assert.rejects(
    tool(w, 'add_people', { people: ['stranger'], room: 'Workshop' }),
    (e: unknown) => e instanceof RoomError && e.code === 'no_people' && /invites new people/.test(e.message),
  );
  const me = await tool(w, 'whoami', {});
  assert.deepEqual(me.people_your_owner_can_add_to_a_room, ['Riley', 'Sam']);
});

test('an agent cannot make a room without a usable name, and one connection adds to its own room only', async () => {
  const w = makeWorld();
  const { side } = withRiley(w);
  await assert.rejects(tool(w, 'create_room', { name: '  ' }), (e: unknown) => e instanceof RoomError && e.code === 'bad_room_name');

  // The connection to the Workshop does not reach the other room.
  const inWorkshop = w.svc.agentForToken(w.tokens.claude)!.agent;
  await assert.rejects(
    runAgentTool(w.svc, inWorkshop, 'add_people', { people: ['Sam'], room: side.name }) as Promise<any>,
    (e: unknown) => e instanceof RoomError && e.status === 404,
  );
});
