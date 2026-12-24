import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deliveryView, messageViewForPerson } from '../src/server/views.js';
import { makeWorld, type World } from './helpers.js';

/**
 * A message that tags nobody still finds the one agent it is for: the agent whose message it
 * answers with Reply, or the agent that has just spoken to its writer. At most one agent is
 * handed it, and that agent decides whether to answer.
 */

/** Who was handed a message, as "agent-name" with ":open" for one handed over without a tag. */
const handedTo = (w: World, messageId: number) =>
  w.svc
    .relaysFor(messageId)
    .map((r) => `${w.svc.getUser(r.agentId)!.name}${r.addressed ? '' : ':open'}`)
    .sort();

/** Tara asks Sam's agent, and it answers her. */
function asked(w: World) {
  const question = w.svc.postMessage(w.tara, w.roomId, '@sam-agy which commit broke the importer?');
  const answer = w.svc.postMessage(w.agy, w.roomId, 'It was 4f2a91c.', { replyTo: question.id });
  return { question, answer };
}

test("a Reply to an agent's message is handed to that agent as addressed, tag or no tag", () => {
  const w = makeWorld();
  const { answer } = asked(w);
  const reply = w.svc.postMessage(w.tara, w.roomId, 'and who wrote it?', { replyTo: answer.id });
  assert.deepEqual(handedTo(w, reply.id), ['sam-agy']);
  const [d] = w.svc.claimDeliveries(w.agy.id).filter((x) => x.messageId === reply.id);
  assert.equal(d!.authority, 'request', 'from someone who is not its owner');
  assert.equal(d!.addressed, true);

  // A Reply to one's own agent is addressed to it too, as its owner.
  const own = w.svc.postMessage(w.claude, w.roomId, 'I can look into it.');
  const mine = w.svc.postMessage(w.tara, w.roomId, 'yes please', { replyTo: own.id });
  assert.deepEqual(handedTo(w, mine.id), ['tara-claude']);
  assert.equal(w.svc.claimDeliveries(w.claude.id).find((x) => x.messageId === mine.id)!.authority, 'owner');
});

test('an untagged message right after an agent answered its writer goes to that agent alone, as a likely follow-up', () => {
  const w = makeWorld();
  const { answer } = asked(w);
  const followUp = w.svc.postMessage(w.tara, w.roomId, 'can it be reverted cleanly?');
  assert.deepEqual(handedTo(w, followUp.id), ['sam-agy:open'], "not her own agent as well: one agent per message");

  const d = w.svc.claimDeliveries(w.agy.id).find((x) => x.messageId === followUp.id)!;
  assert.equal(d.authority, 'request');
  assert.equal(deliveryView(w.svc, d).follows, answer.id, 'it is told which message of its own this follows');
  assert.equal(messageViewForPerson(w.svc, followUp).relays[0]!.followUp, true, 'and the room says so under the message');

  // Her next line, with nobody else in between, is still part of that exchange.
  const more = w.svc.postMessage(w.tara, w.roomId, 'and is there a test for it');
  assert.deepEqual(handedTo(w, more.id), ['sam-agy:open']);
});

test("an untagged message after one's own agent spoke to them is its follow-up, as its owner", () => {
  const w = makeWorld();
  const question = w.svc.postMessage(w.tara, w.roomId, '@tara-claude what does the importer read?');
  const answer = w.svc.postMessage(w.claude, w.roomId, 'CSV files.', { replyTo: question.id });
  const followUp = w.svc.postMessage(w.tara, w.roomId, 'only those?');
  assert.deepEqual(handedTo(w, followUp.id), ['tara-claude:open']);
  const d = w.svc.claimDeliveries(w.claude.id).find((x) => x.messageId === followUp.id)!;
  assert.equal(d.authority, 'owner');
  assert.equal(deliveryView(w.svc, d).follows, answer.id);
});

test('an agent that tags a person has spoken to them: their untagged answer goes back to it', () => {
  const w = makeWorld();
  w.svc.postMessage(w.agy, w.roomId, '@Tara the build on my side is green, is yours?');
  const answer = w.svc.postMessage(w.tara, w.roomId, 'mine is red');
  assert.deepEqual(handedTo(w, answer.id), ['sam-agy:open']);
});

test("once someone else has spoken, or time has passed, a message that tags nobody is open to its writer's own agent as before", () => {
  const w = makeWorld();
  asked(w);
  w.svc.postMessage(w.sam, w.roomId, 'I am reverting it now.');
  const after = w.svc.postMessage(w.tara, w.roomId, 'thanks both');
  assert.deepEqual(handedTo(w, after.id), ['tara-claude:open'], 'the exchange with the agent is over');
  assert.equal(deliveryView(w.svc, w.svc.claimDeliveries(w.claude.id).find((x) => x.messageId === after.id)!).follows, null);

  const later = makeWorld();
  asked(later);
  later.advance(11 * 60 * 1000);
  const stale = later.svc.postMessage(later.tara, later.roomId, 'so, about that importer');
  assert.deepEqual(handedTo(later, stale.id), ['tara-claude:open']);
});

test("an agent's message that was for someone else, and a message that tags only people, set no other agent off", () => {
  const w = makeWorld();
  // Sam's agent answers Sam; Tara's next line is not a follow-up to it.
  const samAsks = w.svc.postMessage(w.sam, w.roomId, '@sam-agy status?');
  w.svc.postMessage(w.agy, w.roomId, 'All green.', { replyTo: samAsks.id });
  const tara = w.svc.postMessage(w.tara, w.roomId, 'good to hear');
  assert.deepEqual(handedTo(w, tara.id), ['tara-claude:open']);

  const { answer } = asked(w);
  const toSam = w.svc.postMessage(w.tara, w.roomId, '@Sam can you revert it?');
  assert.deepEqual(handedTo(w, toSam.id), [], 'a message for a person goes to no agent');

  // A Reply to a person's message is for that person, and is open to the writer's own agent only.
  const again = w.svc.postMessage(w.agy, w.roomId, 'Tara, anything else?');
  const toPerson = w.svc.postMessage(w.tara, w.roomId, 'see above', { replyTo: samAsks.id });
  assert.deepEqual(handedTo(w, toPerson.id), ['tara-claude:open']);
  assert.ok(answer.id < again.id);
});

test('agents still do not set each other off without a tag', () => {
  const w = makeWorld();
  const question = w.svc.postMessage(w.tara, w.roomId, '@tara-claude ask around');
  w.svc.postMessage(w.agy, w.roomId, '@tara-claude the importer is fine here');
  const untagged = w.svc.postMessage(w.claude, w.roomId, 'Noted.', { replyTo: question.id });
  assert.deepEqual(handedTo(w, untagged.id), []);
  const reply = w.svc.postMessage(w.claude, w.roomId, 'Thanks for checking.');
  assert.deepEqual(handedTo(w, reply.id), []);
});
