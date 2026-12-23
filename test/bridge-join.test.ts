import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { roomKey, serverNameFor } from '../integrations/antigravity/shared.mjs';
import { eventually, say, roomTexts, startLive, type Live } from './live.js';

/**
 * `node bridge.mjs join <link>`: one command instead of four hand-edited files.
 * Each test gets a home folder of its own, so nothing of the real one is read or written.
 */

const BRIDGE = resolve('integrations/antigravity/bridge.mjs');
const HOOK = resolve('integrations/antigravity/pretooluse-hook.mjs');
const FAKE_AGY = resolve('test/fixtures/fake-agy.mjs');

let live: Live;
const homes: string[] = [];
before(async () => {
  live = await startLive();
});
after(async () => {
  await live.close();
  for (const home of homes) rmSync(home, { recursive: true, force: true });
});

function newHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'tandem-home-'));
  homes.push(home);
  return home;
}

async function connectLink(name: string, roomId = live.roomId): Promise<string> {
  const made = await live.sam.api('POST', '/api/agents/connect', { name, room: roomId });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  return made.body.link;
}

/** Where join keeps the settings of one room, under a home folder of the test's. */
const settingsOf = (home: string, roomId: string) => join(home, '.tandem', 'rooms', roomKey(roomId), 'bridge.json');

async function runJoin(home: string, args: string[]) {
  const child = spawn(process.execPath, [BRIDGE, 'join', ...args], {
    env: { ...process.env, HOME: home, USERPROFILE: home, TANDEM_CONFIG: '' },
    cwd: home,
  });
  let out = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (out += c));
  const code = await new Promise((r) => child.on('exit', r));
  return { code, out };
}

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

test('join writes the bridge settings and the three Antigravity files from one link', async () => {
  const home = newHome();
  const { code, out } = await runJoin(home, [await connectLink('sam-agy'), '--workspace', join(home, 'workshop')]);
  assert.equal(code, 0, out);
  assert.match(out, /Connected to "Workshop" as sam-agy, the agent of Sam/);

  const server = serverNameFor(live.roomId);
  const bridge = read(settingsOf(home, live.roomId));
  assert.equal(bridge.url, live.url);
  assert.match(bridge.token, /^ara_/);
  assert.equal(bridge.workspace, join(home, 'workshop'));
  assert.deepEqual(bridge.room, { id: live.roomId, name: 'Workshop' });
  assert.equal(bridge.mcpServerName, server);

  const mcp = read(join(home, '.gemini', 'config', 'mcp_config.json'));
  assert.deepEqual(mcp.mcpServers, {
    [server]: { serverUrl: `${live.url}/mcp`, headers: { Authorization: `Bearer ${bridge.token}` } },
  });

  const hooks = read(join(home, '.gemini', 'config', 'hooks.json'));
  const hook = hooks['tandem-approval'].PreToolUse[0];
  assert.equal(hook.matcher, '*');
  assert.equal(hook.hooks[0].timeout, 120);
  assert.equal(
    hook.hooks[0].command,
    `node "${HOOK}" --wait=100`,
    'the hook waits less long than its own timeout, and finds the room of each session by itself',
  );

  const settings = read(join(home, '.gemini', 'antigravity-cli', 'settings.json'));
  assert.deepEqual(settings.permissions.allow, [`mcp(${server}/*)`]);

  // The token it stored is the agent's.
  const me = await fetch(`${live.url}/api/agent/me`, { headers: { Authorization: `Bearer ${bridge.token}` } });
  assert.equal(((await me.json()) as any).you, 'sam-agy');
});

test('join adds to files that exist, keeps a copy of each, and leaves a broken one alone', async () => {
  const home = newHome();
  const config = join(home, '.gemini', 'config');
  mkdirSync(config, { recursive: true });
  mkdirSync(join(home, '.gemini', 'antigravity-cli'), { recursive: true });
  writeFileSync(
    join(config, 'mcp_config.json'),
    JSON.stringify({
      mcpServers: {
        linter: { command: 'node', args: ['lint.js'] },
        // This room server under the plain name, as a setup without rooms left it.
        'tandem': { serverUrl: `${live.url}/mcp`, headers: { Authorization: 'Bearer ara_gone' } },
      },
    }),
  );
  writeFileSync(join(config, 'hooks.json'), '{ this is not json');
  writeFileSync(
    join(home, '.gemini', 'antigravity-cli', 'settings.json'),
    JSON.stringify({ agentMode: 'plan', permissions: { allow: ['command(git)'], deny: ['command(rm)'] } }),
  );

  const { code, out } = await runJoin(home, [await connectLink('sam-agy')]);
  assert.equal(code, 0, out);

  const server = serverNameFor(live.roomId);
  const mcp = read(join(config, 'mcp_config.json'));
  assert.deepEqual(Object.keys(mcp.mcpServers), ['linter', server], "the room's tools go by the room's own name only");
  assert.deepEqual(Object.keys(read(join(config, 'mcp_config.json.before-tandem')).mcpServers), ['linter', 'tandem']);

  const settings = read(join(home, '.gemini', 'antigravity-cli', 'settings.json'));
  assert.equal(settings.agentMode, 'plan');
  assert.deepEqual(settings.permissions, { allow: ['command(git)', `mcp(${server}/*)`], deny: ['command(rm)'] });

  assert.equal(readFileSync(join(config, 'hooks.json'), 'utf8'), '{ this is not json');
  assert.match(out, /left alone: it is not a JSON object\s+.*hooks\.json/);
  assert.match(out, /has to be fixed by hand/);
});

test('--bridge-only touches nothing of Antigravity, and a used or made-up link writes nothing', async () => {
  const home = newHome();
  const link = await connectLink('sam-agy');
  assert.equal((await runJoin(home, [link, '--bridge-only'])).code, 0);
  assert.ok(existsSync(settingsOf(home, live.roomId)));
  assert.ok(!existsSync(join(home, '.gemini')));

  const other = newHome();
  const used = await runJoin(other, [link]);
  assert.equal(used.code, 1);
  assert.match(used.out, /did not accept the link/);
  assert.equal((await runJoin(other, ['not-a-link'])).code, 1);
  assert.ok(!existsSync(join(other, '.tandem')));
  assert.ok(!existsSync(join(other, '.gemini')));
});

test('the bridge starts from what join wrote', async () => {
  const home = newHome();
  assert.equal((await runJoin(home, [await connectLink('sam-agy'), '--bridge-only'])).code, 0);
  const file = settingsOf(home, live.roomId);
  writeFileSync(file, JSON.stringify({ ...read(file), agyCommand: process.execPath, agyArgs: [FAKE_AGY] }));

  const bridge = spawn(process.execPath, [BRIDGE], { env: { ...process.env, HOME: home, USERPROFILE: home, TANDEM_CONFIG: '' } });
  try {
    await eventually(async () => {
      const members = (await live.sam.api('GET', `/api/rooms/${live.roomId}`)).body.members;
      return members.find((m: any) => m.name === 'sam-agy')?.online;
    });
  } finally {
    bridge.kill();
  }
});

async function runHook(home: string, input: unknown, env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [HOOK, '--wait=5'], {
    env: { ...process.env, HOME: home, USERPROFILE: home, TANDEM_CONFIG: '', TANDEM_BRIDGE: '', ...env },
  });
  let out = '';
  child.stdout.on('data', (c) => (out += c));
  child.stdin.end(JSON.stringify(input));
  await new Promise((r) => child.on('exit', r));
  return JSON.parse(out);
}

test('two rooms on one computer: one bridge serves both, each with a session, a folder and tools of its own', async () => {
  const home = newHome();
  const tools = (await live.sam.api('POST', '/api/rooms', { name: 'Tools' })).body.room;
  // The stand-in for agy is in a room's settings before join adds the rest, so the bridge never starts the real one.
  const useFakeAgy = (roomId: string) => {
    const file = settingsOf(home, roomId);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, JSON.stringify({ agyCommand: process.execPath, agyArgs: [FAKE_AGY] }));
  };

  useFakeAgy(live.roomId);
  assert.equal((await runJoin(home, [await connectLink('sam-agy'), '--workspace', join(home, 'workshop')])).code, 0);
  mkdirSync(join(home, 'workshop'));
  mkdirSync(join(home, 'tools'));

  let log = '';
  const bridge = spawn(process.execPath, [BRIDGE], { env: { ...process.env, HOME: home, USERPROFILE: home, TANDEM_CONFIG: '' } });
  bridge.stdout.on('data', (c) => (log += c));
  bridge.stderr.on('data', (c) => (log += c));
  try {
    await eventually(async () => log.includes('[Workshop] connected to'));

    // A second room is connected while the bridge runs: it is picked up without a restart.
    useFakeAgy(tools.id);
    const joined = await runJoin(home, [await connectLink('sam-agy', tools.id), '--workspace', join(home, 'tools')]);
    assert.match(joined.out, /Connected to "Tools" as sam-agy/);
    await eventually(async () => log.includes('[Tools] connected to'), 15_000);

    const theatre = read(settingsOf(home, live.roomId));
    const other = read(settingsOf(home, tools.id));
    assert.notEqual(theatre.token, other.token);
    assert.deepEqual([theatre.workspace, other.workspace], [join(home, 'workshop'), join(home, 'tools')]);
    const mcp = read(join(home, '.gemini', 'config', 'mcp_config.json')).mcpServers;
    assert.deepEqual(Object.keys(mcp).sort(), [serverNameFor(live.roomId), serverNameFor(tools.id)].sort());
    assert.equal(mcp[serverNameFor(tools.id)].headers.Authorization, `Bearer ${other.token}`);

    // Each room's question is answered in that room, by that room's own conversation.
    await say(live.sam, live.roomId, '@sam-agy is the theatre build green?');
    await say(live.sam, tools.id, '@sam-agy is the linter updated?');
    const answersIn = async (roomId: string) =>
      (await roomTexts(live.sam, roomId)).filter((m) => m.from === 'sam-agy').map((m) => m.text);
    await eventually(async () => (await answersIn(live.roomId)).length && (await answersIn(tools.id)).length);
    assert.deepEqual(await answersIn(live.roomId), ['ECHO authority=OWNER text=@sam-agy is the theatre build green?']);
    assert.deepEqual(await answersIn(tools.id), ['ECHO authority=OWNER text=@sam-agy is the linter updated?']);

    const conversations = (roomId: string) => read(join(settingsOf(home, roomId), '..', 'bridge-state.json')).conversationIds as string[];
    assert.equal(conversations(live.roomId).length, 1);
    assert.equal(conversations(tools.id).length, 1);
    assert.notEqual(conversations(live.roomId)[0], conversations(tools.id)[0]);

    // The approval hook knows which room a session belongs to from its conversation alone.
    const mine = { name: 'call_mcp_tool', args: { ServerName: serverNameFor(tools.id), ToolName: 'reply' } };
    const inTools = await runHook(home, { conversationId: conversations(tools.id)[0], toolCall: mine });
    assert.equal(inTools.decision, 'auto_approve', "a room's own tools pass");
    const crossed = await runHook(home, { conversationId: conversations(live.roomId)[0], toolCall: mine });
    assert.equal(crossed.decision, 'deny', "the other room's tools are refused");
    assert.match(crossed.reason, /This session answers in one room/);
    const plain = await runHook(home, {
      conversationId: conversations(live.roomId)[0],
      toolCall: { name: 'mcp_tandem_reply', args: {} },
    });
    assert.equal(plain.decision, 'deny', 'so are room tools under the plain name');
    assert.deepEqual(await runHook(home, { conversationId: 'someone-elses-session', toolCall: mine }), {}, 'a session no bridge started is left alone');
  } finally {
    bridge.kill();
  }
});

