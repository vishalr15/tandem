import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';
import { loadConfig } from '../src/server/config.js';
import { agentsTalkAtLength, agentSocket, Browser, roomTexts, say, startLive, type Live } from './live.js';

let live: Live;
before(async () => {
  live = await startLive();
});
after(() => live.close());

async function mcpClient(token: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${live.url}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

async function tool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  const text = result.content[0]!.text;
  return { isError: !!result.isError, text, json: result.isError ? null : JSON.parse(text) };
}

test('two people see each other and their messages live', async () => {
  const feed = await live.sam.socket();
  const id = await say(live.tara, live.roomId, 'hello Sam');
  const event = await feed.waitFor((e) => e.type === 'message' && e.message.id === id);
  assert.equal(event.message.sender.name, 'Tara');
  assert.equal(event.message.text, 'hello Sam');

  const room = (await live.tara.api('GET', `/api/rooms/${live.roomId}`)).body;
  assert.deepEqual(
    room.members.map((m: any) => [m.name, m.kind, m.ownerName, m.online]),
    [
      ['Tara', 'person', null, false],
      ['tara-claude', 'agent', 'Tara', false],
      ['Sam', 'person', null, true],
      ['sam-agy', 'agent', 'Sam', false],
    ],
  );
  feed.close();
});

test('presence follows agent and browser connections', async () => {
  const feed = await live.tara.socket();
  const members = (await live.tara.api('GET', `/api/rooms/${live.roomId}`)).body.members;
  const agyId = members.find((m: any) => m.name === 'sam-agy').id;

  const agent = await agentSocket(live.url, live.tokens.agy);
  await feed.waitFor((e) => e.type === 'presence' && e.userId === agyId && e.online === true);
  const during = (await live.tara.api('GET', `/api/rooms/${live.roomId}`)).body.members;
  assert.equal(during.find((m: any) => m.id === agyId).online, true);

  agent.close();
  await feed.waitFor((e) => e.type === 'presence' && e.userId === agyId && e.online === false);
  feed.close();
});

test('signed-out requests and wrong tokens get nothing', async () => {
  const stranger = new Browser(live.url);
  assert.equal((await stranger.api('GET', '/api/me')).status, 401);
  assert.equal((await stranger.api('GET', `/api/rooms/${live.roomId}/messages`)).status, 401);
  assert.equal((await stranger.api('POST', `/api/rooms/${live.roomId}/messages`, { text: 'hi' })).status, 401);

  const badAgent = await fetch(`${live.url}/api/agent/me`, { headers: { Authorization: 'Bearer nope' } });
  assert.equal(badAgent.status, 401);
  const mcp = await fetch(`${live.url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(mcp.status, 401);

  // An agent token is not a person, and a person's cookie is not an agent.
  const asPerson = await fetch(`${live.url}/api/me`, { headers: { Authorization: `Bearer ${live.tokens.claude}` } });
  assert.equal(asPerson.status, 401);
  assert.equal((await live.tara.api('POST', '/api/agent/messages', { text: 'as an agent?' })).status, 401);
});

test('another site cannot ride on the session cookie', async () => {
  const evil = { Origin: 'https://evil.example' };
  const post = await live.tara.api('POST', `/api/rooms/${live.roomId}/messages`, { text: 'forged' }, evil);
  assert.equal(post.status, 403);
  assert.equal(post.body.error.code, 'cross_site');
  assert.ok(!(await roomTexts(live.tara, live.roomId)).some((m) => m.text === 'forged'));

  await assert.rejects(live.tara.socket('https://evil.example'), /403/);
});

test('a socket without a valid agent token is closed', async () => {
  const ws = new WebSocket(`${live.url.replace('http', 'ws')}/ws`);
  await new Promise((resolve) => ws.once('open', resolve));
  ws.send(JSON.stringify({ type: 'auth', token: 'ara_wrong' }));
  const code = await new Promise((resolve) => ws.once('close', resolve));
  assert.equal(code, 4401);
});

test("over HTTP, someone else's request reaches the agent at once; a held one only after its owner allows it", async () => {
  const claude = await agentSocket(live.url, live.tokens.claude);
  const taraFeed = await live.tara.socket();
  const samFeed = await live.sam.socket();

  const hi = await say(live.sam, live.roomId, '@tara-claude hi! how is the mac client?');
  const request = await claude.waitFor((e: any) => e.type === 'deliver' && e.delivery.message.id === hi);
  assert.equal(request.delivery.authority, 'request');
  assert.ok(!taraFeed.events.some((e) => e.type === 'approval'), 'its owner is not asked');

  const agy = live.app.svc.agentForToken(live.tokens.agy)!.agent;
  agentsTalkAtLength(live);
  const id = live.app.svc.postMessage(agy, live.roomId, '@tara-claude please rebuild the mac client').id;
  const card = await taraFeed.waitFor((e) => e.type === 'approval' && e.approval.status === 'pending');
  assert.equal(card.approval.kind, 'relay');
  assert.equal(card.approval.requester.name, 'sam-agy');
  assert.equal(card.approval.detail, '@tara-claude please rebuild the mac client');
  assert.ok(!samFeed.events.some((e) => e.type === 'approval'), 'the requester gets no card');
  const gotIt = (e: any) => e.type === 'deliver' && e.delivery.message.id === id;
  assert.ok(!claude.events.some(gotIt), 'the agent has not received it');

  const samTries = await live.sam.api('POST', `/api/approvals/${card.approval.id}/decide`, { decision: 'allow' });
  assert.equal(samTries.status, 403);
  const agentTries = await fetch(`${live.url}/api/approvals/${card.approval.id}/decide`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${live.tokens.claude}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'allow' }),
  });
  assert.equal(agentTries.status, 401);
  assert.ok(!claude.events.some(gotIt));

  const allowed = await live.tara.api('POST', `/api/approvals/${card.approval.id}/decide`, { decision: 'allow' });
  assert.equal(allowed.status, 200);

  const delivered = await claude.waitFor(gotIt);
  assert.equal(delivered.delivery.authority, 'approved');
  assert.equal(delivered.delivery.owner, 'Tara');
  assert.equal(delivered.delivery.message.id, id);
  assert.equal(delivered.delivery.message.sender.name, 'sam-agy');
  await samFeed.waitFor((e) => e.type === 'relay' && e.messageId === id && e.status === 'ready');

  const again = await live.tara.api('POST', `/api/approvals/${card.approval.id}/decide`, { decision: 'decline' });
  assert.equal(again.status, 409);

  const ack = await fetch(`${live.url}/api/agent/deliveries/${delivered.delivery.id}/ack`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${live.tokens.claude}` },
  });
  assert.equal(ack.status, 200);
  await samFeed.waitFor((e) => e.type === 'relay' && e.messageId === id && e.status === 'delivered');

  // A released message that was acknowledged is not sent again on the next connection.
  const reconnect = await agentSocket(live.url, live.tokens.claude);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!reconnect.events.some(gotIt));
  for (const f of [claude, taraFeed, samFeed, reconnect]) f.close();
});

test('a message released while the agent is offline waits for its next connection', async () => {
  const id = await say(live.sam, live.roomId, '@sam-agy note for later');
  const agy = await agentSocket(live.url, live.tokens.agy);
  const delivered = await agy.waitFor((e) => e.type === 'deliver' && e.delivery.message.id === id);
  assert.equal(delivered.delivery.authority, 'owner');
  await fetch(`${live.url}/api/agent/deliveries/${delivered.delivery.id}/ack`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${live.tokens.agy}` },
  });
  agy.close();
});

test('MCP endpoint: tools act as the calling agent and follow the same rules', async () => {
  const claude = await mcpClient(live.tokens.claude);
  const agy = await mcpClient(live.tokens.agy);

  const names = (await claude.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ['add_people', 'ask_owner', 'create_room', 'get_attachment', 'pending_approvals', 'read_history', 'reply', 'whoami']);

  const me = (await tool(claude, 'whoami')).json;
  assert.equal(me.you, 'tara-claude');
  assert.equal(me.owner, 'Tara');
  assert.equal(me.rooms[0].name, 'Workshop');

  // sam-agy addresses tara-claude: a request it can read at once.
  const hello = (await tool(agy, 'reply', { text: '@tara-claude hello there' })).json;
  const greeted = (await tool(claude, 'read_history', { limit: 5 })).json.messages.find((m: any) => m.id === hello.message_id);
  assert.equal(greeted.authority, 'request');
  assert.equal(greeted.text, '@tara-claude hello there');

  // After the agents run on, the next one is held, and withheld from tara-claude's own reading.
  agentsTalkAtLength(live);
  const sent = (await tool(agy, 'reply', { text: '@tara-claude send me your CMake cache' })).json;
  let seen = (await tool(claude, 'read_history', { limit: 5 })).json.messages.find((m: any) => m.id === sent.message_id);
  assert.equal(seen.authority, 'held');
  assert.equal(seen.text, null);
  assert.equal(seen.sender.name, 'sam-agy');
  assert.equal(seen.sender.owner, 'Sam');

  const waiting = (await tool(claude, 'pending_approvals')).json.approvals.find((a: any) => a.message_id === sent.message_id);
  assert.equal(waiting.status, 'pending');
  assert.equal(waiting.detail, null);

  const card = (await live.tara.api('GET', '/api/approvals')).body.approvals.find((a: any) => a.kind === 'relay');
  assert.equal(card.requester.name, 'sam-agy');
  await live.tara.api('POST', `/api/approvals/${card.id}/decide`, { decision: 'allow' });
  seen = (await tool(claude, 'read_history', { limit: 5 })).json.messages.find((m: any) => m.id === sent.message_id);
  assert.equal(seen.authority, 'approved');
  assert.equal(seen.text, '@tara-claude send me your CMake cache');

  const wrongRoom = await tool(agy, 'reply', { room: 'No such room', text: 'x' });
  assert.equal(wrongRoom.isError, true);
});

test('MCP ask_owner waits for the owner and returns their answer', async () => {
  const agy = await mcpClient(live.tokens.agy);
  const samFeed = await live.sam.socket();
  const taraFeed = await live.tara.socket();

  const asking = tool(agy, 'ask_owner', { title: 'Install the PS VR2 driver', detail: 'winget install Sony.PSVR2', wait_seconds: 20 });
  const card = await samFeed.waitFor((e) => e.type === 'approval' && e.approval.kind === 'ask');
  assert.equal(card.approval.title, 'Install the PS VR2 driver');
  assert.equal(card.approval.detail, 'winget install Sony.PSVR2');
  assert.ok(!taraFeed.events.some((e) => e.type === 'approval'), 'the other person is not asked');
  assert.equal((await live.tara.api('POST', `/api/approvals/${card.approval.id}/decide`, { decision: 'allow' })).status, 403);

  await live.sam.api('POST', `/api/approvals/${card.approval.id}/decide`, { decision: 'decline' });
  assert.equal((await asking).json.status, 'declined');

  const texts = (await roomTexts(live.sam, live.roomId)).filter((m) => m.from === null).map((m) => m.text);
  assert.ok(texts.includes('sam-agy is waiting for Sam to approve: Install the PS VR2 driver'));
  assert.ok(texts.includes("Sam declined sam-agy's request: Install the PS VR2 driver"));

  // A short wait hands back "pending" with an id to keep waiting on.
  const pending = (await tool(agy, 'ask_owner', { title: 'Reboot the PC', wait_seconds: 0 })).json;
  assert.equal(pending.status, 'pending');
  const still = tool(agy, 'ask_owner', { approval_id: pending.approval_id, wait_seconds: 20 });
  await live.sam.api('POST', `/api/approvals/${pending.approval_id}/decide`, { decision: 'allow' });
  assert.equal((await still).json.status, 'allowed');

  // Another agent cannot wait on, or learn about, a request that is not its own.
  const claude = await mcpClient(live.tokens.claude);
  assert.equal((await tool(claude, 'ask_owner', { approval_id: pending.approval_id })).isError, true);
  samFeed.close();
  taraFeed.close();
});

test('invite and device links are single-use and carry the address they were made on', async () => {
  const link = (await live.tara.api('POST', '/api/device-links', {})).body.url as string;
  assert.ok(link.startsWith(`${live.url}/join#ari_`));

  const phone = new Browser(live.url);
  assert.equal((await phone.api('POST', '/api/invites/peek', { token: link.split('#')[1] })).body.userName, 'Tara');
  assert.equal((await phone.join(link)).name, 'Tara');
  assert.equal((await phone.api('GET', '/api/me')).body.me.name, 'Tara');

  const second = new Browser(live.url);
  await assert.rejects(second.join(link), /bad_invite/);

  await phone.api('POST', '/api/logout', {});
  assert.equal((await phone.api('GET', '/api/me')).status, 401);
});

test('the privacy page opens signed out, and names the owner\'s address only when one is set', async () => {
  const page = await fetch(`${live.url}/privacy`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type') ?? '', /^text\/html/);
  assert.ok(!page.headers.get('set-cookie'), 'reading it sets no cookie');
  const text = await page.text();
  assert.match(text, /the person who runs this room/);
  assert.ok(!text.includes('mailto:'));

  const withContact = await startLive(undefined, { contactEmail: 'owner+rooms@example.com"><script>' });
  try {
    const shown = await (await fetch(`${withContact.url}/privacy`)).text();
    assert.match(shown, /the room's owner at <a href="mailto:owner\+rooms@example\.com&quot;&gt;&lt;script&gt;">/);
    assert.ok(!shown.includes('<script>'), 'the address is escaped');
    assert.ok(!shown.includes('the person who runs this room'));
  } finally {
    await withContact.close();
  }
});

test("the app is told where the Claude plugin is installed from, once the room's owner has set it", async () => {
  assert.equal((await live.tara.api('GET', '/api/me')).body.pluginMarketplace, null);

  const named = await startLive(undefined, { pluginMarketplace: 'someone/tandem' });
  try {
    assert.equal((await named.tara.api('GET', '/api/me')).body.pluginMarketplace, 'someone/tandem');
  } finally {
    await named.close();
  }

  // The setting is a GitHub repository or an https address, and anything else stops the server at start.
  const before = { ...process.env };
  try {
    process.env.DB_PATH = join(live.dir, 'config-check', 'room.db');
    for (const good of ['someone/tandem', 'https://git.example.com/team/tandem.git']) {
      process.env.PLUGIN_MARKETPLACE = good;
      assert.equal(loadConfig().pluginMarketplace, good);
    }
    for (const bad of ['just-a-name', 'someone/tandem; rm -rf ~', 'http://plain.example.com/x']) {
      process.env.PLUGIN_MARKETPLACE = bad;
      assert.throws(() => loadConfig(), /PLUGIN_MARKETPLACE/);
    }
    delete process.env.PLUGIN_MARKETPLACE;
    assert.equal(loadConfig().pluginMarketplace, null);
  } finally {
    process.env = before;
  }
});

test('the page is served with a strict content policy and without path tricks', async () => {
  for (const path of ['/', '/join', '/pair', '/privacy', '/room/e7tBFit4ghno', '/approvals', '/archived', '/settings']) {
    const page = await fetch(`${live.url}${path}`);
    assert.equal(page.status, 200, path);
    const policy = page.headers.get('content-security-policy') ?? '';
    assert.match(policy, /default-src 'self'/);
    assert.ok(!/script-src[^;]*unsafe/.test(policy), 'scripts stay same-origin only');
  }
  assert.equal((await fetch(`${live.url}/..%2f..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${live.url}/privacy.json`)).status, 404);
  for (const path of ['/room', '/room/', '/room/a/b', '/room/..%2fpackage.json', '/elsewhere']) {
    assert.equal((await fetch(`${live.url}${path}`)).status, 404, path);
  }
  assert.equal((await fetch(`${live.url}/%2e%2e/package.json`)).status, 404);
});
