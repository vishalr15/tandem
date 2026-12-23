import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { Browser, startLive, type Live } from './live.js';

/**
 * The Antigravity setup link: a page to paste into Antigravity, the setup scripts it names,
 * and the bridge's files those scripts download. None of it uses the ticket up.
 */

let live: Live;
before(async () => {
  live = await startLive();
});
after(async () => {
  await live.close();
});

async function newLink(name: string): Promise<{ link: string; setupUrl: string; ticket: string }> {
  const made = await live.sam.api('POST', '/api/agents/connect', { name, room: live.roomId });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  return { ...made.body, ticket: made.body.link.split('#')[1] };
}

async function get(address: string) {
  const res = await fetch(address);
  return { status: res.status, type: res.headers.get('content-type') ?? '', text: await res.text() };
}

test('a connect link comes with a setup page that names the agent, its owner and both commands', async () => {
  const { setupUrl, ticket } = await newLink('sam-agy');
  assert.equal(setupUrl, `${live.url}/connect/antigravity/${ticket}`);

  const page = await get(setupUrl);
  assert.equal(page.status, 200);
  assert.match(page.type, /^text\/plain/);
  assert.match(page.text, /as "sam-agy", the agent of Sam/);
  assert.ok(page.text.includes(`irm ${setupUrl}/setup.ps1 | iex`));
  assert.ok(page.text.includes(`curl -fsSL ${setupUrl}/setup.sh | sh`));

  // Reading the page used nothing up: the ticket still connects.
  const peek = await new Browser(live.url).api('POST', '/api/agent/pair/peek', { ticket });
  assert.equal(peek.status, 200);
  assert.equal(peek.body.agent, 'sam-agy');
});

test('the setup scripts carry the room, the ticket and the agent, and download the bridge from this room', async () => {
  const { setupUrl, ticket } = await newLink('sam-agy');

  const ps1 = await get(`${setupUrl}/setup.ps1`);
  assert.equal(ps1.status, 200);
  assert.ok(ps1.text.includes(`$Room = '${live.url}'`));
  assert.ok(ps1.text.includes(`$Ticket = '${ticket}'`));
  assert.ok(ps1.text.includes(`$Agent = 'sam-agy'`));
  assert.ok(ps1.text.includes(`"$Room/connect/antigravity/$Ticket/files/$f"`));
  assert.ok(ps1.text.includes(`join "$Room/pair#$Ticket"`));

  const sh = await get(`${setupUrl}/setup.sh`);
  assert.equal(sh.status, 200);
  assert.ok(sh.text.startsWith('#!/bin/sh\n'));
  assert.ok(sh.text.includes(`ROOM='${live.url}'`));
  assert.ok(sh.text.includes(`TICKET='${ticket}'`));
  const parsed = spawnSync('sh', ['-n'], { input: sh.text });
  assert.equal(parsed.status, 0, `setup.sh does not parse: ${parsed.stderr}`);
});

test('the bridge files come byte for byte from integrations/antigravity, and nothing else is served', async () => {
  const { setupUrl } = await newLink('sam-agy');
  for (const name of ['bridge.mjs', 'join.mjs', 'shared.mjs', 'pretooluse-hook.mjs']) {
    const file = await get(`${setupUrl}/files/${name}`);
    assert.equal(file.status, 200, name);
    assert.equal(file.text, readFileSync(resolve('integrations/antigravity', name), 'utf8'), name);
  }
  assert.equal((await get(`${setupUrl}/files/bridge.example.json`)).status, 404);
  assert.equal((await get(`${setupUrl}/files/..%2Fpackage.json`)).status, 404);
});

test('once the ticket is used, or for a ticket the room never made, there is no page, script or file', async () => {
  const { setupUrl, ticket } = await newLink('sam-agy');
  const used = await new Browser(live.url).api('POST', '/api/agent/pair', { ticket, label: 'test' });
  assert.equal(used.status, 200);

  for (const address of [setupUrl, `${setupUrl}/setup.ps1`, `${setupUrl}/setup.sh`, `${setupUrl}/files/bridge.mjs`]) {
    assert.equal((await get(address)).status, 404, address);
  }
  const unknown = await get(`${live.url}/connect/antigravity/art_nothing`);
  assert.equal(unknown.status, 404);
  assert.match(unknown.text, /Make a new link in the room/);
});
