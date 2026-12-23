import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AGENT_RUN_LIMIT, RoomError } from '../src/server/core.js';
import { detectType } from '../src/server/files.js';
import { looksPrivate } from '../src/server/privacy.js';
import { makeWorld } from './helpers.js';
import { Browser, say, startLive, type Live } from './live.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');

function rejects(fn: () => unknown, status: number, code?: string) {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof RoomError, `expected a RoomError, got ${String(err)}`);
    assert.equal(err.status, status);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

// ---------------------------------------------------------------- held replies

test('a reply that looks private waits for the owner where others can read the room, and only there', () => {
  const w = makeWorld();
  const q = w.svc.postMessage(w.tara, w.roomId, '@tara-claude how do I reach the build box?');
  const before = w.svc.history(w.tara, w.roomId).length;

  const posted = w.svc.agentPost(w.claude, w.roomId, 'ssh tara@10.0.4.17, key in /Users/tara/.ssh/id_ed25519', { replyTo: q.id });
  assert.ok('held' in posted);
  const held = posted.held;
  assert.equal(held.kind, 'post');
  assert.equal(held.ownerId, w.tara.id);
  assert.deepEqual(held.reasons, ['an IP address', 'a file path in a home folder']);
  assert.equal(w.svc.history(w.tara, w.roomId).length, before, 'nothing was posted');
  rejects(() => w.svc.decide(w.sam, held.id, 'allow'), 403);

  w.svc.decide(w.tara, held.id, 'allow');
  const last = w.svc.history(w.tara, w.roomId).at(-1)!;
  assert.equal(last.senderId, w.claude.id);
  assert.equal(last.replyTo, q.id);

  const declined = w.svc.agentPost(w.claude, w.roomId, 'the password is hunter22');
  assert.ok('held' in declined);
  w.svc.decide(w.tara, declined.held.id, 'decline');
  assert.notEqual(w.svc.history(w.tara, w.roomId).at(-1)!.text, 'the password is hunter22');

  // In a room nobody else reads, the same text goes straight through.
  const own = w.svc.createRoom(w.tara, 'Just me');
  assert.ok('message' in w.svc.agentPost(w.claude, own.id, 'ssh tara@10.0.4.17'));
});

test("a reply to someone else's request that carries code or files waits for the owner; small talk and the owner's own asks do not", () => {
  const w = makeWorld();
  const ask = w.svc.postMessage(w.sam, w.roomId, '@tara-claude hi! can you share the shader you use?');

  const hello = w.svc.agentPost(w.claude, w.roomId, 'Hi Sam! I will check with Tara first.', { replyTo: ask.id });
  assert.ok('message' in hello, 'small talk goes straight out');

  const shader = 'Here it is:\n```glsl\nvoid main() { gl_FragColor = vec4(1.0); }\n```';
  const code = w.svc.agentPost(w.claude, w.roomId, shader, { replyTo: ask.id });
  assert.ok('held' in code, 'code for someone else waits');
  assert.deepEqual(code.held.reasons, ['code']);
  assert.equal(code.held.ownerId, w.tara.id);

  // With no reply_to, the reply answers the last message the agent was handed: Sam's.
  assert.ok('held' in w.svc.agentPost(w.claude, w.roomId, shader));

  const file = w.svc.addFile(w.claude, {
    id: 'shader-file', purpose: 'message', roomId: w.roomId, name: 'fov.glsl', mime: 'text/plain', kind: 'document', size: 40, sha256: 'x',
  });
  const withFile = w.svc.agentPost(w.claude, w.roomId, 'attached', { replyTo: ask.id, files: [file.id] });
  assert.ok('held' in withFile);
  assert.deepEqual(withFile.held.reasons, ['a file']);

  // The owner asking for the same thing gets it at once.
  const mine = w.svc.postMessage(w.tara, w.roomId, '@tara-claude paste the shader here for Sam');
  assert.ok('message' in w.svc.agentPost(w.claude, w.roomId, shader, { replyTo: mine.id }));
});

test('a held reply the owner declines is told to the agent once, with what looked private', () => {
  const w = makeWorld();
  const posted = w.svc.agentPost(w.claude, w.roomId, 'The token is ghp_abcdefghijklmnopqrstuvwxyz0123456789AB');
  assert.ok('held' in posted);
  w.svc.decide(w.tara, posted.held.id, 'decline');
  const told = w.svc.takeNotices(w.claude.id);
  assert.equal(told.length, 1);
  assert.equal(told[0]!.kind, 'post');
  assert.equal(told[0]!.status, 'declined');
  assert.deepEqual(told[0]!.reasons, ['a key or token']);
  assert.deepEqual(w.svc.takeNotices(w.claude.id), []);

  // A reply the owner allows is simply posted: nothing more to tell.
  const again = w.svc.agentPost(w.claude, w.roomId, 'The token is ghp_abcdefghijklmnopqrstuvwxyz0123456789AB');
  assert.ok('held' in again);
  w.svc.decide(w.tara, again.held.id, 'allow');
  assert.deepEqual(w.svc.takeNotices(w.claude.id), []);
});

test('an owner can ask to see every reply first, and a held reply expires unposted', () => {
  const w = makeWorld();
  const reviewed = w.svc.updateAgent(w.tara, w.claude.id, { reviewReplies: true });
  const posted = w.svc.agentPost(reviewed, w.roomId, 'Nothing private here.');
  assert.ok('held' in posted);
  assert.deepEqual(posted.held.reasons, []);
  w.advance(11 * 60 * 1000);
  w.svc.sweepExpired();
  assert.equal(w.svc.getApproval(posted.held.id)!.status, 'expired');
  assert.ok(!w.svc.history(w.tara, w.roomId).some((m) => m.text === 'Nothing private here.'));
});

test('the privacy check names what it found and leaves ordinary text alone', () => {
  assert.deepEqual(looksPrivate('Built in 9.6 ms on version 1.2.3, see src/main.ts and @sam-agy'), []);
  assert.deepEqual(looksPrivate('use sk-proj-abcdefghijklmnopqrstuv'), ['a key or token']);
  assert.deepEqual(looksPrivate('-----BEGIN OPENSSH PRIVATE KEY-----'), ['a private key']);
  assert.deepEqual(looksPrivate('password: correct-horse'), ['a password']);
  assert.deepEqual(looksPrivate('it runs on build01.corp'), ['a private host name']);
  assert.deepEqual(looksPrivate('localhost is 127.0.0.1'), []);
});

// ---------------------------------------------------------------- files

test('file types are decided from the bytes, and anything that could run is refused', () => {
  assert.deepEqual(detectType('photo.PNG', PNG), { mime: 'image/png', kind: 'image', isText: false });
  assert.equal(detectType('renamed.txt', PNG).mime, 'image/png', 'the bytes win over the name');
  assert.equal(detectType('spec.pdf', PDF).mime, 'application/pdf');
  assert.deepEqual(detectType('notes.md', Buffer.from('# hi\n')), { mime: 'text/markdown', kind: 'document', isText: true });
  for (const [name, bytes] of [
    ['logo.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ['page.html', Buffer.from('<html><script>alert(1)</script></html>')],
    ['tool.exe', Buffer.from('MZ\x90\x00')],
    ['data.txt', Buffer.from([0x66, 0x00, 0x6f])],
    ['fake.docx', Buffer.from('not a zip')],
  ] as const) {
    assert.throws(() => detectType(name, bytes as Buffer), (e: unknown) => e instanceof RoomError && e.code === 'bad_type', name);
  }
});

test("who may read a file: the room, an agent once the message reaches it, and an unsent file's uploader", () => {
  const w = makeWorld();
  const outsider = w.svc.redeemInvite(w.svc.ensureSetupInvite() ?? w.svc.createDeviceLink(w.tara), {}).user;
  const add = (by: typeof w.sam, roomId: string) =>
    w.svc.addFile(by, { id: `f${Math.random().toString(36).slice(2)}`, purpose: 'message', roomId, name: 'a.png', mime: 'image/png', kind: 'image', size: 10, sha256: 'x' });

  const unsent = add(w.sam, w.roomId);
  assert.equal(w.svc.canReadFile(w.sam, unsent), true);
  assert.equal(w.svc.canReadFile(w.tara, unsent), false, 'not yet sent');
  rejects(() => w.svc.postMessage(w.tara, w.roomId, 'mine now', { files: [unsent.id] }), 400, 'bad_file');

  const m = w.svc.postMessage(w.sam, w.roomId, '@tara-claude look at this', { files: [unsent.id] });
  const sent = w.svc.getFile(unsent.id)!;
  assert.equal(sent.messageId, m.id);
  assert.equal(w.svc.canReadFile(w.tara, sent), true);
  assert.equal(w.svc.canReadFile(w.agy, sent), true);
  assert.equal(outsider.id === w.tara.id || w.svc.canReadFile(outsider, sent), outsider.id === w.tara.id);
  assert.equal(w.svc.canReadFile(w.claude, sent), true, 'the request reached the agent, with its file');
  assert.equal(w.svc.viewForAgent(w.claude, m).attachments[0]!.name, 'a.png');
  rejects(() => w.svc.postMessage(w.sam, w.roomId, 'again', { files: [unsent.id] }), 400, 'bad_file');

  // A request held for the owner, after agents ran on, keeps its file from the agent too.
  for (let i = 0; i < AGENT_RUN_LIMIT; i++) w.svc.postMessage(i % 2 ? w.agy : w.claude, w.roomId, `step ${i + 1}`);
  const fromAgy = add(w.agy, w.roomId);
  const held = w.svc.postMessage(w.agy, w.roomId, '@tara-claude and this one', { files: [fromAgy.id] });
  assert.equal(w.svc.canReadFile(w.claude, w.svc.getFile(fromAgy.id)!), false, 'held for its owner');
  assert.deepEqual(w.svc.viewForAgent(w.claude, held).attachments, []);
  w.svc.decide(w.tara, w.svc.approvalsForOwner(w.tara.id)[0]!.id, 'allow');
  assert.equal(w.svc.canReadFile(w.claude, w.svc.getFile(fromAgy.id)!), true);
});

// ---------------------------------------------------------------- rooms

test('a direct conversation is made once, keeps to its two people, and no agent is in it', () => {
  const w = makeWorld();
  const d = w.svc.openDirect(w.tara, w.sam.id);
  assert.equal(d.kind, 'direct');
  assert.equal(w.svc.openDirect(w.sam, w.tara.id).id, d.id);
  assert.deepEqual(w.svc.membersOf(d.id).map((u) => u.name).sort(), ['Sam', 'Tara']);

  // Nothing said there reaches an agent, and agents can neither read nor post there.
  w.svc.postMessage(w.tara, d.id, 'just between us');
  w.svc.postMessage(w.sam, d.id, '@tara-claude are you there?');
  assert.deepEqual(w.svc.pendingDeliveries(w.claude.id), []);
  assert.deepEqual(w.svc.pendingDeliveries(w.agy.id), []);
  assert.ok(!w.svc.roomsFor(w.claude).some((r) => r.id === d.id));
  assert.equal(w.svc.canAccessRoom(w.claude, d.id), false);
  rejects(() => w.svc.history(w.claude, d.id), 404, 'no_room');
  rejects(() => w.svc.agentPost(w.claude, d.id, 'hello'), 404, 'no_room');
  rejects(() => w.svc.updateRoom(w.tara, d.id, { name: 'renamed' }), 400, 'direct');
  rejects(() => w.svc.openDirect(w.claude, w.sam.id), 403);

  rejects(() => w.svc.openDirect(w.tara, w.claude.id), 404, 'not_found');
});

test('unread counts, mentions, read marks, mute, archive, leave', () => {
  const w = makeWorld();
  w.svc.postMessage(w.sam, w.roomId, 'morning');
  w.svc.postMessage(w.sam, w.roomId, '@Tara can you look?');
  w.svc.postMessage(w.sam, w.roomId, '@everyone standup in 5');
  w.svc.postMessage(w.tara, w.roomId, 'my own message is not unread');
  let stats = w.svc.roomStats(w.tara, w.roomId);
  assert.equal(stats.unread, 0, 'writing marks everything before it read');

  w.svc.postMessage(w.sam, w.roomId, 'one more for @tara-claude');
  w.svc.postMessage(w.sam, w.roomId, 'and a plain one');
  stats = w.svc.roomStats(w.tara, w.roomId);
  assert.deepEqual([stats.unread, stats.mentions], [2, 1]);
  assert.equal(stats.last!.text, 'and a plain one');
  assert.deepEqual([stats.people, stats.agents], [2, 2]);

  w.svc.markRead(w.tara, w.roomId, 999999);
  assert.equal(w.svc.roomStats(w.tara, w.roomId).unread, 0);

  w.svc.setRoomFlag(w.tara, w.roomId, 'muted', true);
  w.svc.setRoomFlag(w.tara, w.roomId, 'archived', true);
  stats = w.svc.roomStats(w.tara, w.roomId);
  assert.deepEqual([stats.muted, stats.archived], [true, true]);
  assert.equal(w.svc.roomStats(w.sam, w.roomId).muted, false, 'flags are per person');

  w.svc.leaveRoom(w.sam, w.roomId);
  assert.equal(w.svc.canAccessRoom(w.sam, w.roomId), false);
  assert.equal(w.svc.canAccessRoom(w.agy, w.roomId), false, 'their agents leave with them');
  rejects(() => w.svc.postMessage(w.agy, w.roomId, 'still here?'), 404);
});

test('@everyone reaches every person and the writer\'s own agents, never another owner\'s agent', () => {
  const w = makeWorld();
  w.svc.postMessage(w.tara, w.roomId, '@everyone let us ship');
  assert.deepEqual(w.svc.pendingDeliveries(w.claude.id).map((d) => d.addressed), [true]);
  assert.deepEqual(w.svc.pendingDeliveries(w.agy.id), []);
  assert.deepEqual(w.svc.approvalsForOwner(w.sam.id), [], 'no card for Sam');
});

test('adding a person needs a room in common; renaming and describing a room', () => {
  const w = makeWorld();
  const side = w.svc.createRoom(w.tara, 'Side');
  w.svc.addPerson(w.tara, side.id, w.sam.id);
  assert.equal(w.svc.canAccessRoom(w.sam, side.id), true);
  const lone = w.svc.createRoom(w.tara, 'Lone');
  const third = w.svc.redeemInvite(w.svc.createInvite(w.tara, lone.id), { name: 'Third' }).user;
  rejects(() => w.svc.addPerson(w.sam, side.id, third.id), 404);

  const renamed = w.svc.updateRoom(w.sam, side.id, { name: 'Shipping', description: 'Release work for v2' });
  assert.deepEqual([renamed.name, renamed.description], ['Shipping', 'Release work for v2']);
  rejects(() => w.svc.updateRoom(w.sam, side.id, { description: 'x'.repeat(501) }), 400, 'too_long');
});

// ---------------------------------------------------------------- agents and profiles

test("an agent's profile: rename, brief, where it runs, and its computers by name", () => {
  const w = makeWorld();
  const renamed = w.svc.updateAgent(w.tara, w.claude.id, { name: 'scout-two', description: 'Works on the renderer', client: 'claude' });
  assert.deepEqual([renamed.name, renamed.description, renamed.client], ['scout-two', 'Works on the renderer', 'claude']);
  rejects(() => w.svc.updateAgent(w.tara, w.claude.id, { name: 'Sam' }), 409, 'name_taken');
  rejects(() => w.svc.updateAgent(w.tara, w.claude.id, { client: 'gpt' as never }), 400, 'bad_client');
  rejects(() => w.svc.updateAgent(w.sam, w.claude.id, { description: 'mine now' }), 404);

  const { ticket } = w.svc.createPairTicket(w.tara, 'scout-two', w.roomId);
  const { token } = w.svc.redeemPairTicket(ticket, 'workshop on MacBook');
  assert.deepEqual(w.svc.sessionsOf(w.claude.id).map((s) => [s.label, s.roomId]), [['workshop on MacBook', w.roomId]]);
  assert.equal(w.svc.agentForToken(token)!.agent.id, w.claude.id);

  rejects(() => w.svc.createAgent(w.tara, 'no-token-yet'), 409, 'one_agent');
  const riya = w.svc.redeemInvite(w.svc.createInvite(w.tara, w.roomId), { name: 'Riya' }).user;
  const fresh = w.svc.createAgent(riya, 'no-token-yet', { description: 'later' });
  assert.equal(fresh.token, null);
  assert.deepEqual(w.svc.sessionsOf(fresh.agent.id), []);

  assert.equal(w.tara.onboardedAt, null);
  w.svc.markOnboarded(w.tara);
  assert.ok(w.svc.getUser(w.tara.id)!.onboardedAt);
});

// ---------------------------------------------------------------- over HTTP

let live: Live;
before(async () => {
  live = await startLive();
});
after(() => live.close());

async function upload(who: Browser, path: string, name: string, bytes: Buffer, type = 'application/octet-stream') {
  const res = await fetch(`${live.url}${path}`, {
    method: 'POST',
    headers: { Cookie: who.cookie, Origin: live.url, 'Content-Type': type, 'X-File-Name': encodeURIComponent(name) },
    body: bytes,
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

test('HTTP: upload an image and a document, send them, and serve them safely to the room only', async () => {
  const img = await upload(live.sam, `/api/files?room=${live.roomId}`, 'screen shot.png', PNG, 'image/png');
  assert.equal(img.status, 200, JSON.stringify(img.body));
  assert.deepEqual([img.body.file.kind, img.body.file.mime, img.body.file.name], ['image', 'image/png', 'screen shot.png']);
  const doc = await upload(live.sam, `/api/files?room=${live.roomId}`, 'notes.md', Buffer.from('# Release\n- ship it\n'));
  assert.equal(doc.body.file.mime, 'text/markdown');

  assert.equal((await upload(live.sam, `/api/files?room=${live.roomId}`, 'x.svg', Buffer.from('<svg/>'))).status, 415);
  assert.equal((await upload(live.sam, `/api/files?room=${live.roomId}`, 'big.png', Buffer.alloc(21 * 1024 * 1024))).status, 413);
  assert.equal((await upload(new Browser(live.url), `/api/files?room=${live.roomId}`, 'a.png', PNG)).status, 401);

  // Before it is sent, only the uploader can open it.
  const early = await fetch(`${live.url}${img.body.file.url}`, { headers: { Cookie: live.tara.cookie } });
  assert.equal(early.status, 404);

  const sent = await live.sam.api('POST', `/api/rooms/${live.roomId}/messages`, {
    text: '',
    files: [img.body.file.id, doc.body.file.id],
  });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.deepEqual(sent.body.message.attachments.map((f: any) => f.name), ['screen shot.png', 'notes.md']);

  const shown = await fetch(`${live.url}${img.body.file.url}`, { headers: { Cookie: live.tara.cookie } });
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get('content-type'), 'image/png');
  assert.match(shown.headers.get('content-disposition')!, /^inline; filename\*=UTF-8''screen%20shot\.png$/);
  assert.match(shown.headers.get('content-security-policy')!, /sandbox/);
  assert.deepEqual(Buffer.from(await shown.arrayBuffer()), PNG);

  const text = await fetch(`${live.url}${doc.body.file.url}`, { headers: { Cookie: live.tara.cookie } });
  assert.equal(text.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.match(text.headers.get('content-disposition')!, /^attachment/);

  assert.equal((await fetch(`${live.url}${img.body.file.url}`)).status, 401);
  assert.equal((await fetch(`${live.url}/files/fNOPE/x.png`, { headers: { Cookie: live.tara.cookie } })).status, 404);
});

test("HTTP: an agent gets its own name and profile picture: with each message, from whoami, and to look at", async () => {
  const agentCall = (path: string, body?: unknown) =>
    fetch(`${live.url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${live.tokens.claude}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

  const me = (await live.tara.api('GET', '/api/me')).body;
  const claude = me.agents.find((a: any) => a.name === 'tara-claude');
  const photo = await upload(live.tara, `/api/agents/${claude.id}/avatar`, 'scout.png', PNG);
  assert.equal(photo.status, 200, JSON.stringify(photo.body));

  const who = (await agentCall('/api/agent/tools/whoami', {})).body.result;
  assert.equal(who.you, 'tara-claude');
  assert.equal(who.your_picture.mime, 'image/png');
  assert.equal((await agentCall('/api/agent/me')).body.picture.id, who.your_picture.id);

  const look = await agentCall('/api/agent/tools/get_attachment', { id: who.your_picture.id });
  assert.equal(look.status, 200, JSON.stringify(look.body));

  await live.tara.api('POST', `/api/rooms/${live.roomId}/messages`, { text: '@tara-claude what do you look like?' });
  const events = (await agentCall('/api/agent/events')).body.deliveries as any[];
  const d = events.at(-1);
  assert.deepEqual(d.you, { name: 'tara-claude', picture: who.your_picture });
  for (const e of events) await agentCall(`/api/agent/deliveries/${e.id}/ack`, {});
});

test('HTTP: an agent reads attachments with get_attachment: text inline, images as MCP images', async () => {
  const doc = await upload(live.tara, `/api/files?room=${live.roomId}`, 'plan.txt', Buffer.from('step 1: build\nstep 2: test\n'));
  const img = await upload(live.tara, `/api/files?room=${live.roomId}`, 'ui.png', PNG);
  await live.tara.api('POST', `/api/rooms/${live.roomId}/messages`, {
    text: '@tara-claude here is the plan',
    files: [doc.body.file.id, img.body.file.id],
  });

  const viaHttp = await fetch(`${live.url}/api/agent/tools/get_attachment`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${live.tokens.claude}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: doc.body.file.id }),
  });
  const textResult = ((await viaHttp.json()) as any).result;
  assert.equal(textResult.text, 'step 1: build\nstep 2: test\n');

  const client = new Client({ name: 'test', version: '0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${live.url}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${live.tokens.claude}` } },
    }),
  );
  const result = (await client.callTool({ name: 'get_attachment', arguments: { id: img.body.file.id } })) as any;
  assert.equal(result.content[1].type, 'image');
  assert.equal(result.content[1].mimeType, 'image/png');
  assert.deepEqual(Buffer.from(result.content[1].data, 'base64'), PNG);

  // Sam's agent is in the room too, but the plain-HTTP answer carries no image bytes.
  const asAgy = await fetch(`${live.url}/api/agent/tools/get_attachment`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${live.tokens.agy}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: img.body.file.id }),
  });
  const agyResult = ((await asAgy.json()) as any).result;
  assert.equal(agyResult.__image, undefined);
  assert.match(agyResult.download_path, /^\/files\//);
  const bytes = await fetch(`${live.url}${agyResult.download_path}`, { headers: { Authorization: `Bearer ${live.tokens.agy}` } });
  assert.equal(bytes.status, 200);

  // A program that reads answers only as text gets the bytes as base64; a browser does not.
  const asText = await fetch(`${live.url}/files/${img.body.file.id}?as=base64`, { headers: { Authorization: `Bearer ${live.tokens.agy}` } });
  assert.equal(asText.status, 200);
  const encoded = (await asText.json()) as any;
  assert.equal(encoded.name, 'ui.png');
  assert.deepEqual(Buffer.from(encoded.base64, 'base64'), PNG);
  const inBrowser = await live.tara.api('GET', `/files/${img.body.file.id}?as=base64`);
  assert.equal(inBrowser.status, 400);
});

test("HTTP: the sidebar's room list, reading, direct messages, people, and decided approvals", async () => {
  await say(live.sam, live.roomId, 'unread one');
  await say(live.sam, live.roomId, 'unread two for @Tara');
  let me = (await live.tara.api('GET', '/api/me')).body;
  let room = me.rooms.find((r: any) => r.id === live.roomId);
  assert.ok(room.unread >= 2);
  assert.ok(room.mentions >= 1);
  assert.equal(room.lastMessage.text, 'unread two for @Tara');
  assert.equal(me.me.onboarded, false);

  const lastId = (await live.tara.api('GET', `/api/rooms/${live.roomId}/messages`)).body.messages.at(-1).id;
  await live.tara.api('POST', `/api/rooms/${live.roomId}/read`, { lastId });
  me = (await live.tara.api('GET', '/api/me')).body;
  room = me.rooms.find((r: any) => r.id === live.roomId);
  assert.deepEqual([room.unread, room.mentions], [0, 0]);

  const people = (await live.tara.api('GET', '/api/people')).body.people;
  const samId = people.find((p: any) => p.name === 'Sam').id;
  const direct = (await live.tara.api('POST', '/api/direct', { userId: samId })).body.room;
  assert.deepEqual([direct.kind, direct.name, direct.directWith.name], ['direct', 'Sam', 'Sam']);
  const fromSam = (await live.sam.api('GET', '/api/me')).body.rooms.find((r: any) => r.id === direct.id);
  assert.equal(fromSam.name, 'Tara', 'each side sees the other person');

  await live.tara.api('POST', '/api/me/onboarded', {});
  assert.equal((await live.tara.api('GET', '/api/me')).body.me.onboarded, true);

  const decided = (await live.tara.api('GET', '/api/approvals?status=decided')).body.approvals;
  assert.ok(Array.isArray(decided));
});

test('HTTP: profile photos, a new agent without a token, its computers, and a held reply card', async () => {
  const photo = await upload(live.tara, '/api/me/avatar', 'me.png', PNG);
  assert.equal(photo.status, 200, JSON.stringify(photo.body));
  assert.match(photo.body.avatarUrl, /^\/files\//);
  assert.equal((await upload(live.tara, '/api/me/avatar', 'me.pdf', PDF)).status, 415);
  assert.equal((await live.tara.api('GET', '/api/me')).body.me.avatarUrl, photo.body.avatarUrl);

  assert.equal((await live.tara.api('POST', '/api/agents', { name: 'tara-mobile' })).status, 409, 'one agent each');
  const riya = new Browser(live.url);
  await riya.join((await live.tara.api('POST', `/api/rooms/${live.roomId}/invites`, {})).body.url, { name: 'Mira' });
  const made = await riya.api('POST', '/api/agents', { name: 'riya-mobile', description: 'Answers on the go', client: 'claude' });
  assert.equal(made.status, 200);
  assert.equal(made.body.token, undefined, 'connected later with a link');
  assert.deepEqual([made.body.agent.description, made.body.agent.client, made.body.agent.sessions], ['Answers on the go', 'claude', []]);
  const agentPhoto = await upload(riya, `/api/agents/${made.body.agent.id}/avatar`, 'bot.png', PNG);
  assert.equal(agentPhoto.status, 200);
  assert.equal((await upload(live.sam, `/api/agents/${made.body.agent.id}/avatar`, 'bot.png', PNG)).status, 404);

  const link = (await riya.api('POST', '/api/agents/connect', { name: 'riya-mobile', room: live.roomId })).body.link;
  const paired = await fetch(`${live.url}/api/agent/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket: link.split('#')[1], label: 'phone' }),
  }).then((r) => r.json() as Promise<any>);
  const sessions = (await riya.api('GET', `/api/agents/${made.body.agent.id}/sessions`)).body.sessions;
  assert.equal(sessions[0].label, 'phone');
  const removed = await riya.api('DELETE', `/api/agents/${made.body.agent.id}/sessions/${sessions[0].id}`);
  assert.equal(removed.status, 200);
  const after = await fetch(`${live.url}/api/agent/me`, { headers: { Authorization: `Bearer ${paired.token}` } });
  assert.equal(after.status, 401, 'a disconnected computer loses access at once');

  const held = await fetch(`${live.url}/api/agent/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${live.tokens.claude}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'mail me at tara@example.com', room: 'Workshop' }),
  });
  assert.equal(held.status, 202);
  const heldBody = (await held.json()) as any;
  assert.deepEqual(heldBody.reasons, ['an email address']);
  const card = (await live.tara.api('GET', '/api/approvals')).body.approvals.find((a: any) => a.id === heldBody.approval_id);
  assert.equal(card.kind, 'post');
  assert.equal(card.detail, 'mail me at tara@example.com');
  await live.tara.api('POST', `/api/approvals/${card.id}/decide`, { decision: 'allow' });
  const last = (await live.sam.api('GET', `/api/rooms/${live.roomId}/messages`)).body.messages.at(-1);
  assert.deepEqual([last.sender.name, last.text], ['tara-claude', 'mail me at tara@example.com']);
});

test('a database from before the welcome steps keeps its people out of them; people who join later get them', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const Database = (await import('better-sqlite3')).default;
  const { openDb } = await import('../src/server/db.js');
  const { RoomService: Service } = await import('../src/server/core.js');

  const dir = mkdtempSync(join(tmpdir(), 'tandem-upgrade-'));
  try {
    const file = join(dir, 'room.db');
    const firstDb = openDb(file);
    const first = new Service(firstDb);
    const tara = first.redeemInvite(first.ensureSetupInvite()!, { name: 'Tara', roomName: 'Room' }).user;
    firstDb.close();
    // The database as an older version left it: no welcome column at all.
    const raw = new Database(file);
    raw.exec('ALTER TABLE users DROP COLUMN onboarded_at');
    raw.close();

    const upgraded = new Service(openDb(file));
    assert.notEqual(upgraded.getUser(tara.id)!.onboardedAt, null);
    const roomId = upgraded.roomsFor(upgraded.getUser(tara.id)!)[0]!.id;
    const sam = upgraded.redeemInvite(upgraded.createInvite(upgraded.getUser(tara.id)!, roomId), { name: 'Sam' }).user;
    assert.equal(sam.onboardedAt, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a person changes their own name and profile; names that break the rule or are taken are refused', async () => {
  const riya = new Browser(live.url);
  await riya.join((await live.tara.api('POST', `/api/rooms/${live.roomId}/invites`, {})).body.url, { name: 'riya' });

  const changed = await riya.api('PATCH', '/api/me', { name: 'Riya_K', description: 'Builds the Windows side.' });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.me.name, 'Riya_K');
  assert.equal(changed.body.me.description, 'Builds the Windows side.');

  // The room shows the new name to everyone in it.
  const members = (await live.tara.api('GET', `/api/rooms/${live.roomId}`)).body.members as { name: string }[];
  assert.ok(members.some((m) => m.name === 'Riya_K'));
  assert.ok(!members.some((m) => m.name === 'riya'));

  assert.equal((await riya.api('PATCH', '/api/me', { name: 'tara' })).status, 409, 'taken, whatever the case');
  assert.equal((await riya.api('PATCH', '/api/me', { name: 'R K' })).status, 400, 'no spaces');
  assert.equal((await riya.api('GET', '/api/me')).body.me.name, 'Riya_K', 'a refused name changes nothing');
});
