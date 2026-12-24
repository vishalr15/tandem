import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { BRIDGE_FILES } from '../src/server/bridge-setup.js';
import { CLAUDE_PLUGIN_VERSION, isOlder, readLatest, updateNeeded, type Latest } from '../src/server/versions.js';
import { agentViewForOwner } from '../src/server/views.js';
import { makeWorld } from './helpers.js';
import { agentSocket, eventually, roomTexts, say, startLive, type Live } from './live.js';

/**
 * The programs that connect an agent say which they are and their version. The room knows
 * the newest of each, tells an owner when theirs is older, and passes on an owner's word to
 * a bridge to fetch the newest itself.
 */

const BRIDGE_SOURCE = resolve('integrations/antigravity');
const FAKE_AGY = resolve('test/fixtures/fake-agy.mjs');
const SHIPPED = readLatest(BRIDGE_SOURCE);

test('versions are compared number by number', () => {
  assert.equal(isOlder('0.9.0', '0.10.0'), true);
  assert.equal(isOlder('1.0.0', '1.0.0'), false);
  assert.equal(isOlder('2.0.0', '1.9.9'), false);
  assert.match(SHIPPED['antigravity-bridge']!, /^\d+\.\d+\.\d+$/, "the bridge's version is among its files");
  const manifest = JSON.parse(readFileSync(resolve('integrations/claude-app/.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(CLAUDE_PLUGIN_VERSION, manifest.version, "the server names the version in the plugin's manifest");
});

test("a connection that has not said what runs it is taken for what its name, or its owner's choice, says", () => {
  const w = makeWorld();
  const latest: Latest = { 'claude-plugin': '0.8.0', 'antigravity-bridge': '1.0.0' };
  const [byHand] = w.svc.sessionsOf(w.claude.id);
  assert.equal(updateNeeded(w.claude, byHand!, latest), null, 'a token set up by hand is left alone');

  const paired = w.svc.redeemPairTicket(w.svc.createPairTicket(w.tara, 'tara-claude', w.roomId).ticket, 'workshop (Claude)');
  const claude = w.svc.sessionsOf(paired.agent.id)[0]!;
  const about = (s: { id: string; roomId: string; label: string }) => ({ sessionId: s.id, roomId: s.roomId, label: s.label });
  assert.deepEqual(updateNeeded(paired.agent, claude, latest), {
    program: 'claude-plugin',
    from: null,
    to: '0.8.0',
    selfUpdate: false,
    ...about(claude),
  });

  const sams = w.svc.updateAgent(w.sam, w.agy.id, { client: 'antigravity' });
  const bridge = w.svc.sessionsOf(w.svc.redeemPairTicket(w.svc.createPairTicket(w.sam, 'sam-agy', w.roomId).ticket, 'DESKTOP-7').agent.id)[0]!;
  assert.deepEqual(updateNeeded(sams, bridge, latest), {
    program: 'antigravity-bridge',
    from: null,
    to: '1.0.0',
    selfUpdate: false,
    ...about(bridge),
  });

  // Once it says, its word counts: the newest needs nothing, an older one says from which version.
  w.svc.noteProgram(bridge.id, 'antigravity-bridge', '1.0.0');
  assert.equal(updateNeeded(sams, w.svc.sessionsOf(w.agy.id)[0]!, latest), null);
  w.svc.noteProgram(bridge.id, 'antigravity-bridge', '0.9.0');
  assert.deepEqual(updateNeeded(sams, w.svc.sessionsOf(w.agy.id)[0]!, latest), {
    program: 'antigravity-bridge',
    from: '0.9.0',
    to: '1.0.0',
    selfUpdate: true,
    ...about(bridge),
  });
});

test('an owner is told of an older program while nothing is connected through it, from what it last said or from having been connected at all', () => {
  const latest: Latest = { 'claude-plugin': '0.8.0', 'antigravity-bridge': '1.0.0' };
  const updatesOf = (w: ReturnType<typeof makeWorld>, agentId: string) =>
    agentViewForOwner(w.svc, w.svc.getUser(agentId)!, () => false, () => false, latest).updates;

  // It said its version, and the connection is gone since: the room remembers what it ran on.
  const said = makeWorld();
  const paired = said.svc.redeemPairTicket(said.svc.createPairTicket(said.tara, 'tara-claude', said.roomId).ticket, 'workshop (Claude)');
  const session = said.svc.sessionsOf(paired.agent.id)[0]!;
  said.svc.noteProgram(session.id, 'claude-plugin', '0.7.5');
  said.svc.removeSession(said.tara, paired.agent.id, session.id);
  assert.deepEqual(updatesOf(said, paired.agent.id), [
    { program: 'claude-plugin', from: '0.7.5', to: '0.8.0', selfUpdate: false, sessionId: null, roomId: null, label: 'workshop (Claude)' },
  ]);
  // Connected again with the newest, nothing is left to say.
  const again = said.svc.redeemPairTicket(said.svc.createPairTicket(said.tara, 'tara-claude', said.roomId).ticket, 'workshop (Claude)');
  said.svc.noteProgram(said.svc.sessionsOf(again.agent.id)[0]!.id, 'claude-plugin', '0.8.0');
  assert.deepEqual(updatesOf(said, again.agent.id), []);

  // It never said, and the room ended its connection for being idle: it ran on a program from before programs said.
  const silent = makeWorld();
  silent.svc.updateAgent(silent.tara, silent.claude.id, { client: 'claude' });
  silent.advance(7 * 60 * 60 * 1000);
  assert.equal(silent.svc.sweepIdleAgents(6 * 60 * 60 * 1000), 2);
  assert.deepEqual(updatesOf(silent, silent.claude.id), [
    { program: 'claude-plugin', from: null, to: '0.8.0', selfUpdate: false, sessionId: null, roomId: null, label: null },
  ]);
  assert.deepEqual(updatesOf(silent, silent.agy.id), [], 'an agent whose owner picked no program is not guessed at');

  // Where its owner says it runs decides which program that is, and "somewhere else" ends it.
  silent.svc.updateAgent(silent.tara, silent.claude.id, { client: 'antigravity' });
  assert.deepEqual(updatesOf(silent, silent.claude.id).map((u) => [u.program, u.from]), [['antigravity-bridge', null]]);
  silent.svc.updateAgent(silent.tara, silent.claude.id, { client: 'other' });
  assert.deepEqual(updatesOf(silent, silent.claude.id), []);

  // An agent that moved to another program is judged by what it is connected through now.
  const moved = makeWorld();
  const first = moved.svc.sessionsOf(moved.claude.id)[0]!;
  moved.svc.noteProgram(first.id, 'claude-plugin', '0.7.5');
  const bridge = moved.svc.redeemPairTicket(moved.svc.createPairTicket(moved.tara, 'tara-claude', moved.roomId).ticket, 'DESKTOP-7');
  moved.svc.noteProgram(moved.svc.sessionsOf(bridge.agent.id)[0]!.id, 'antigravity-bridge', '1.0.0');
  assert.deepEqual(updatesOf(moved, moved.claude.id), [], 'the older plugin it ran on before is no longer what it runs on');

  // An agent that was never connected has nothing to update.
  const fresh = makeWorld();
  const riley = fresh.svc.redeemInvite(fresh.svc.createInvite(fresh.tara, fresh.roomId), { name: 'Riley' }).user;
  const agent = fresh.svc.createAgent(riley, 'riley-claude', { client: 'claude' }).agent;
  assert.deepEqual(updatesOf(fresh, agent.id), []);
});

let live: Live;
before(async () => {
  live = await startLive();
});
after(() => live.close());

const asAgent = (token: string, path: string, headers: Record<string, string> = {}) =>
  fetch(live.url + path, { headers: { Authorization: `Bearer ${token}`, ...headers } });

const sessionOf = async (who: Live['tara']) => (await who.api('GET', '/api/me')).body.agents[0].sessions[0];

test('a program says which it is and its version with its requests, and its owner sees when it is older', async () => {
  assert.equal((await sessionOf(live.tara)).program, null);
  assert.deepEqual((await live.tara.api('GET', '/api/me')).body.latest, SHIPPED, 'the page knows the newest of each program');

  await asAgent(live.tokens.claude, '/api/agent/events', { 'X-Tandem-Program': 'claude-plugin/0.0.1' });
  const old = await sessionOf(live.tara);
  assert.equal(old.program, 'claude-plugin');
  assert.equal(old.version, '0.0.1');
  assert.deepEqual(old.update, {
    program: 'claude-plugin',
    from: '0.0.1',
    to: SHIPPED['claude-plugin'],
    selfUpdate: false,
    sessionId: old.id,
    roomId: live.roomId,
    label: old.label,
  });

  const told = await asAgent(live.tokens.claude, '/api/agent/events', { 'X-Tandem-Program': `claude-plugin/${SHIPPED['claude-plugin']}` });
  assert.deepEqual(((await told.json()) as { latest: Latest }).latest, SHIPPED, 'the program is told the newest too');
  assert.equal((await sessionOf(live.tara)).update, null);

  // A name the room does not know, or a version that is not one, changes nothing.
  await asAgent(live.tokens.claude, '/api/agent/events', { 'X-Tandem-Program': 'something-else/9.9.9' });
  await asAgent(live.tokens.claude, '/api/agent/events', { 'X-Tandem-Program': 'claude-plugin/latest' });
  assert.equal((await sessionOf(live.tara)).version, SHIPPED['claude-plugin']);
});

test("the bridge's files are handed to a connected program, and to nobody else", async () => {
  const list = await (await asAgent(live.tokens.agy, '/api/agent/bridge')).json();
  assert.deepEqual(list, { version: SHIPPED['antigravity-bridge'], files: [...BRIDGE_FILES] });
  for (const name of BRIDGE_FILES) {
    const res = await asAgent(live.tokens.agy, `/api/agent/bridge/${name}`);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), readFileSync(join(BRIDGE_SOURCE, name)), name);
  }
  assert.equal((await asAgent(live.tokens.agy, '/api/agent/bridge/bridge.example.json')).status, 404);
  assert.equal((await fetch(`${live.url}/api/agent/bridge/bridge.mjs`)).status, 401);
  assert.equal((await asAgent('ara_wrong', '/api/agent/bridge')).status, 401);
});

test("an owner's word to update reaches the program behind their connection, and only theirs to give", async () => {
  const sam = (await live.sam.api('GET', '/api/me')).body.agents[0];
  const session = sam.sessions[0];
  const path = `/api/agents/${sam.id}/sessions/${session.id}/update`;

  assert.deepEqual((await live.sam.api('POST', path, {})).body, { sent: false }, 'nothing is running to hear it');
  const program = await agentSocket(live.url, live.tokens.agy);
  assert.deepEqual((await live.sam.api('POST', path, {})).body, { sent: true });
  const heard = await program.waitFor((e) => e.type === 'update');
  assert.equal(heard.version, SHIPPED['antigravity-bridge']);

  assert.equal((await live.tara.api('POST', path, {})).status, 404, "someone else's agent");
  program.close();
});

test('a bridge told to update fetches the newest files, starts again from them and says its new version', async () => {
  // The bridge as it was installed on a computer, and a room that ships a newer one.
  const installed = mkdtempSync(join(tmpdir(), 'tandem-bridge-installed-'));
  const shipped = mkdtempSync(join(tmpdir(), 'tandem-bridge-shipped-'));
  cpSync(BRIDGE_SOURCE, installed, { recursive: true });
  cpSync(BRIDGE_SOURCE, shipped, { recursive: true });
  writeFileSync(join(shipped, 'version.json'), JSON.stringify({ version: '9.9.9' }));
  const room = await startLive(undefined, { bridgeDir: shipped });
  const configFile = join(room.dir, 'bridge.json');
  writeFileSync(
    configFile,
    JSON.stringify({ url: room.url, token: room.tokens.agy, workspace: room.dir, agyCommand: process.execPath, agyArgs: [FAKE_AGY] }),
  );
  const builtInWebSocket = process.allowedNodeEnvironmentFlags.has('--experimental-websocket') ? ['--experimental-websocket'] : [];
  const bridge = spawn(process.execPath, [...builtInWebSocket, join(installed, 'bridge.mjs'), '--config', configFile]);
  let log = '';
  bridge.stdout.on('data', (c) => (log += c));
  bridge.stderr.on('data', (c) => (log += c));
  const session = async () => (await room.sam.api('GET', '/api/me')).body.agents[0].sessions[0];

  try {
    await eventually(async () => log.includes('connected to'));
    const before = await eventually(async () => {
      const s = await session();
      return s.program ? s : null;
    });
    assert.equal(before.program, 'antigravity-bridge');
    assert.equal(before.version, SHIPPED['antigravity-bridge']);
    assert.equal(before.update.from, SHIPPED['antigravity-bridge']);
    assert.equal(before.update.to, '9.9.9');
    assert.equal(before.update.selfUpdate, true);

    const agent = (await room.sam.api('GET', '/api/me')).body.agents[0];
    assert.deepEqual((await room.sam.api('POST', `/api/agents/${agent.id}/sessions/${before.id}/update`, {})).body, { sent: true });

    const after = await eventually(async () => {
      const s = await session();
      return s.version === '9.9.9' ? s : null;
    }, 15_000);
    assert.equal(after.update, null);
    assert.equal(JSON.parse(readFileSync(join(installed, 'version.json'), 'utf8')).version, '9.9.9');
    assert.match(log, /updated the bridge from \S+ to 9\.9\.9: starting again/);

    // It is the same bridge on the same connection, and it still answers.
    await say(room.sam, room.roomId, '@sam-agy still there?');
    await eventually(async () => (await roomTexts(room.sam, room.roomId)).find((m) => m.from === 'sam-agy' && m.text.includes('still there')), 10_000);
  } finally {
    bridge.kill();
    await room.close();
    rmSync(installed, { recursive: true, force: true });
    rmSync(shipped, { recursive: true, force: true });
  }
});
