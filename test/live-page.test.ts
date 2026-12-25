import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatsWithNews, joinPage, keepCounts, keepRequests, tabTitle } from '../web/src/lib/live.js';

const m = (id: number, roomId = 'r1') => ({ id, roomId, text: `#${id}` });
const ids = (list: { id: number }[]) => list.map((x) => x.id);

test('a message that arrives while the page is being fetched stays in the room', () => {
  assert.deepEqual(ids(joinPage([m(1), m(2), m(3)], [m(1), m(2)], 'r1')), [1, 2, 3]);
  assert.deepEqual(ids(joinPage([m(1)], [], 'r1')), [1], 'also when it is the first of the room');
});

test('the fetched page fills in what the page missed, and earlier messages stay loaded when it joins up with them', () => {
  assert.deepEqual(ids(joinPage([m(1), m(2), m(3)], [m(3), m(4), m(5)], 'r1')), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids(joinPage([m(1), m(2)], [m(8), m(9)], 'r1')), [8, 9], 'a gap in between is not hidden');
});

test('the fetched text of a message wins, and messages of another room are left out', () => {
  const page = [{ ...m(2), text: 'approved 3 requests' }];
  assert.deepEqual(joinPage([m(2), m(7, 'r2')], page, 'r1'), page);
});

const room = (patch: object) => ({ archived: false, muted: false, unread: 0, mentions: 0, lastMessage: null as { createdAt: number } | null, ...patch });

test('unread counts keep what arrived live, and stay at zero for a room just read', () => {
  const fetched = room({ unread: 1, lastMessage: { createdAt: 100 } });
  assert.equal(keepCounts(fetched, room({ unread: 2, lastMessage: { createdAt: 200 } }), false).unread, 2);
  assert.equal(keepCounts(fetched, room({ unread: 0, lastMessage: { createdAt: 100 } }), false).unread, 1);
  assert.equal(keepCounts(fetched, room({ unread: 0, lastMessage: { createdAt: 100 } }), true).unread, 0);
  assert.equal(keepCounts(fetched, undefined, false).unread, 1);
});

test('a request that arrives or ends while the page is being fetched is right afterwards', () => {
  const heard = new Map([
    ['b', { id: 'b', status: 'allowed' }],
    ['c', { id: 'c', status: 'pending' }],
  ]);
  const fetched = [{ id: 'a', status: 'pending' }, { id: 'b', status: 'pending' }];
  assert.deepEqual(keepRequests(fetched, heard).map((a) => a.id), ['a', 'c']);
});

test('the tab name counts the chats with something new, each once', () => {
  const chat = (id: string, patch: object = {}) => ({ ...room(patch), id });
  const rooms = [
    chat('busy', { unread: 12 }),
    chat('one', { unread: 1 }),
    chat('read'),
    chat('muted', { unread: 9, muted: true }),
    chat('muted-tagged', { unread: 9, mentions: 2, muted: true }),
    chat('archived', { unread: 5, archived: true }),
  ];
  assert.equal(chatsWithNews(rooms, []), 3);
  const ask = (id: string) => ({ room: { id } });
  assert.equal(chatsWithNews(rooms, [ask('busy'), ask('read'), ask('read')]), 4, 'a request makes its chat count, once');
  assert.equal(tabTitle(4, 'Workshop'), '(4) Workshop · Tandem');
  assert.equal(tabTitle(0, 'Workshop'), 'Workshop · Tandem');
  assert.equal(tabTitle(240, ''), '(99+) Tandem');
});
