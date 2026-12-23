/**
 * A local try-out: a fresh room with two people, each owning one agent connected to it, plus
 * the scripted stand-in running as the second person's agent.
 *
 *   npm run demo
 *
 * It prints one sign-in link per person. The two links use different host names
 * (localhost and 127.0.0.1) so one browser can hold both sign-ins side by side.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from '../src/server/app.js';
import { oauthConfigFromEnv } from '../src/server/oauth.js';

const port = Number(process.env.PORT ?? 8787);
const dataDir = resolve('data/demo');
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });

const app = createApp({ dbPath: resolve(dataDir, 'room.db'), oauth: oauthConfigFromEnv() });
await app.listen(port);
const { svc } = app;

const first = svc.redeemInvite(svc.ensureSetupInvite()!, { name: 'Maya', roomName: 'Workshop' }).user;
const room = svc.roomsFor(first)[0]!;
const second = svc.redeemInvite(svc.createInvite(first, room.id), { name: 'Sam' }).user;
// Each agent gets a token for the demo's one room.
const claude = svc.createAgent(first, 'maya-claude', { roomId: room.id });
const scripted = svc.createAgent(second, 'sam-agent', { roomId: room.id });

const url = `http://localhost:${port}`;
const claudeFile = resolve(dataDir, 'claude.json');
writeFileSync(claudeFile, JSON.stringify({ url, token: claude.token }, null, 2), { mode: 0o600 });

console.log(`\nRoom "${room.name}" is running at ${url}\n`);
console.log(`Sign in as ${first.name}:   http://localhost:${port}/join#${svc.createDeviceLink(first)}`);
console.log(`Sign in as ${second.name}:      http://127.0.0.1:${port}/join#${svc.createDeviceLink(second)}`);
console.log(`\n${second.name}'s agent "${scripted.agent.name}" is the scripted stand-in, started below.`);
console.log(`${first.name}'s agent "${claude.agent.name}" is for a Claude Code session. Its credentials are in:`);
console.log(`  ${claudeFile}`);
console.log('Point the channel at them with TANDEM_CONFIG (see "Claude Code" in the README).\n');

const stand = spawn(process.execPath, ['--import', 'tsx', 'scripts/scripted-agent.ts'], {
  env: { ...process.env, TANDEM_URL: url, TANDEM_TOKEN: scripted.token! },
  stdio: 'inherit',
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stand.kill();
    void app.close().then(() => process.exit(0));
  });
}
