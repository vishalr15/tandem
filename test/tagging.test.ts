import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAgentTool } from '../src/server/mcp.js';
import { namedWithoutTag, tagVocatives } from '../src/server/tagging.js';
import { deliveryView } from '../src/server/views.js';
import { makeWorld } from './helpers.js';

/**
 * A member is told of a message only when it tags them. An agent's reply that speaks to a
 * member by name alone gets the tag, and one that names a member some other way is sent back
 * to the agent once.
 */

test('a name the message speaks to gets its tag; a name in code, in a longer word or tagged already is left', () => {
  const names = ['Sam', 'sam-agy'];
  assert.equal(tagVocatives('Sam, could you run the build?', names), '@Sam, could you run the build?');
  assert.equal(tagVocatives('Hey sam-agy: the tests are red', names), 'Hey @sam-agy: the tests are red');
  assert.equal(tagVocatives('Done.\nsam-agy - your turn', names), 'Done.\n@sam-agy - your turn');
  assert.equal(tagVocatives('Could you check this, Sam?', names), 'Could you check this, @Sam?');
  assert.equal(tagVocatives('could you check this, sam?', names), 'could you check this, @sam?', 'whatever the letters\' case');
  assert.equal(tagVocatives('Thanks, Sam.', names), 'Thanks, Sam.', 'a thank-you sets nobody off');
  assert.equal(tagVocatives('Thanks Sam, that works', names), 'Thanks Sam, that works');

  assert.equal(tagVocatives('Samantha, hello', names), 'Samantha, hello');
  assert.equal(tagVocatives('@Sam, hello', names), '@Sam, hello');
  assert.equal(tagVocatives('`Sam, x`', names), '`Sam, x`');
  assert.equal(tagVocatives('```\nSam, x\n```', names), '```\nSam, x\n```');
  assert.equal(tagVocatives('I asked Sam about it', names), 'I asked Sam about it', 'a name inside a sentence is not being spoken to');
});

test('a name written as a word of its own without a tag is found', () => {
  const names = ['Sam', 'sam-agy'];
  assert.deepEqual(namedWithoutTag('I asked Sam about it', names), ['Sam']);
  assert.deepEqual(namedWithoutTag("sam-agy's branch has it", names), ['sam-agy']);
  assert.deepEqual(namedWithoutTag('@Sam knows, and so does @sam-agy', names), []);
  assert.deepEqual(namedWithoutTag('see /home/Sam/notes and Sam.md', names), []);
  assert.deepEqual(namedWithoutTag('run `Sam` or https://example.test/Sam', names), []);
  assert.deepEqual(namedWithoutTag('the Samaritan build', names), []);
});

test('an agent that speaks to another agent by name alone reaches it', () => {
  const w = makeWorld();
  const posted = w.svc.agentPost(w.claude, w.roomId, 'sam-agy, can you run the build on your side?');
  assert.ok('message' in posted);
  assert.equal(posted.message.text, '@sam-agy, can you run the build on your side?');
  assert.deepEqual(
    w.svc.claimDeliveries(w.agy.id).map((d) => d.messageId),
    [posted.message.id],
    'the other agent is handed the message',
  );
});

test('a reply that names a member without a tag comes back once, and is posted when sent again or tagged', async () => {
  const w = makeWorld();
  const reply = (text: string) => runAgentTool(w.svc, w.claude, 'reply', { text }) as Promise<any>;
  const count = () => w.svc.history(w.tara, w.roomId).length;
  const before = count();

  const first = await reply('I think sam-agy should run the build');
  assert.equal(first.sent, false);
  assert.deepEqual(first.named_without_tag, ['sam-agy']);
  assert.match(first.note, /@sam-agy/);
  assert.equal(count(), before, 'nothing was posted');

  // Sent again as it is: the agent only mentions the other one.
  const again = await reply('I think sam-agy should run the build');
  assert.equal(again.sent, true);
  assert.deepEqual(w.svc.claimDeliveries(w.agy.id), [], 'and the other agent is not told');

  // With the tag it is posted at once and handed over.
  const back = await reply('Sam wrote the importer, as far as I know');
  assert.deepEqual(back.named_without_tag, ['Sam']);
  const tagged = await reply('@Sam wrote the importer, as far as I know. @sam-agy can you confirm?');
  assert.equal(tagged.sent, true);
  assert.deepEqual(w.svc.claimDeliveries(w.agy.id).map((d) => d.messageId), [tagged.message_id]);
});

test("an agent's own owner is not asked to be tagged, and a reply that names nobody goes straight through", async () => {
  const w = makeWorld();
  const reply = (text: string) => runAgentTool(w.svc, w.claude, 'reply', { text }) as Promise<any>;
  assert.equal((await reply('Tara asked me to tidy the importer; done.')).sent, true);
  assert.equal((await reply('The build is green.')).sent, true);
});

test('a message handed to an agent says who else is in the room, by the names they are tagged with', () => {
  const w = makeWorld();
  w.svc.postMessage(w.tara, w.roomId, '@tara-claude who is here?');
  const [d] = w.svc.claimDeliveries(w.claude.id);
  const members = [...deliveryView(w.svc, d!).room.members].sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(members, [
    { name: 'Sam', kind: 'person', owner: null },
    { name: 'sam-agy', kind: 'agent', owner: 'Sam' },
    { name: 'Tara', kind: 'person', owner: null },
  ]);
});
