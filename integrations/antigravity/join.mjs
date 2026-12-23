// @ts-check
/**
 * `node bridge.mjs join <link>`: connects this computer to one room from a connect link.
 *
 * The link comes from the connect button of a room. It is traded for the agent's
 * credentials for that room, and then every file the bridge and Antigravity need is written:
 *
 *   ~/.tandem/rooms/<key>/bridge.json      where the room is, the agent's token for it, the folder to work in
 *   ~/.gemini/config/mcp_config.json           that room's tools, under a name of their own
 *   ~/.gemini/config/hooks.json                the hook that asks the owner before a tool call
 *   ~/.gemini/antigravity-cli/settings.json    lets that room's tools run
 *
 * Each room connected on this computer has its own settings folder, token, tools and
 * Antigravity session, so a second link adds a room and leaves the first as it is.
 *
 * Files that exist are added to, never replaced, and the first change to one keeps a copy
 * of it beside it, ending in .before-tandem.
 *
 * Options:  --workspace <folder>   the folder the agent works in for this room
 *                                  (default: the one it has, or else where you run this)
 *           --config <file>        keep the settings in this file instead
 *           --bridge-only          write bridge.json and leave Antigravity's files alone
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { dirname, join as pathJoin, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { explicitConfig, homeDir, roomConfigPath, serverNameFor } from './shared.mjs';

const LINK = /^(https?:\/\/[^\s/#]+)\/pair#(art_[A-Za-z0-9_-]+)$/;
/** The name the room's tools have where the room does not say which room a link is for. */
const PLAIN_SERVER_NAME = 'tandem';
const HOOK_NAME = 'tandem-approval';

/**
 * Applies `change` to the JSON object in `path` and says what happened to the file.
 * @param {string} path
 * @param {(data: any) => void} change
 * @returns {'created' | 'updated' | 'already set' | 'left alone: it is not a JSON object'}
 */
function editJson(path, change) {
  const existed = existsSync(path);
  /** @type {any} */
  let data = {};
  let before = '';
  if (existed) {
    before = readFileSync(path, 'utf8');
    try {
      data = JSON.parse(before);
    } catch {
      data = null;
    }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return 'left alone: it is not a JSON object';
  }
  change(data);
  const after = `${JSON.stringify(data, null, 2)}\n`;
  if (existed && JSON.stringify(JSON.parse(before)) === JSON.stringify(data)) return 'already set';
  mkdirSync(dirname(path), { recursive: true });
  const backup = `${path}.before-tandem`;
  if (existed && !existsSync(backup)) copyFileSync(path, backup);
  writeFileSync(path, after, { mode: 0o600 });
  return existed ? 'updated' : 'created';
}

/**
 * @param {string[]} args  what followed `join` on the command line
 * @returns {Promise<number>} the exit code
 */
export async function join(args) {
  const link = args.find((a) => !a.startsWith('--') && LINK.test(a));
  if (!link) {
    console.error('Usage: node bridge.mjs join <link>   The link comes from the connect button of a room.');
    return 1;
  }
  const [, url, ticket] = /** @type {RegExpExecArray} */ (LINK.exec(link));
  const workspaceArg = args.includes('--workspace') ? args[args.indexOf('--workspace') + 1] : undefined;

  /** @type {any} */
  let paired;
  try {
    const res = await fetch(`${url}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The room lists this connection among the agent's computers under the machine's name.
      body: JSON.stringify({ ticket, label: hostname().slice(0, 60) }),
    });
    paired = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`The room did not accept the link: ${paired?.error?.message ?? `it answered ${res.status}`}`);
      return 1;
    }
  } catch (err) {
    console.error(`Could not reach the room at ${url}: ${/** @type {Error} */ (err).message}`);
    return 1;
  }

  /** @type {{id: string, name: string} | null} */
  const room = paired.room && typeof paired.room.id === 'string' ? { id: paired.room.id, name: String(paired.room.name ?? '') } : null;
  const named = explicitConfig(args);
  const bridgeFile = named ?? (room ? roomConfigPath(room.id) : pathJoin(homeDir(), 'bridge.json'));
  const serverName = room ? serverNameFor(room.id) : PLAIN_SERVER_NAME;
  /** @type {[string, string][]} */
  const report = [];
  report.push([
    bridgeFile,
    editJson(bridgeFile, (c) => {
      c.url = url;
      c.token = paired.token;
      if (room) c.room = room;
      c.mcpServerName = serverName;
      c.workspace = resolve(workspaceArg ?? c.workspace ?? process.cwd());
    }),
  ]);

  if (!args.includes('--bridge-only')) {
    const gemini = pathJoin(homedir(), '.gemini');
    const hook = pathJoin(dirname(fileURLToPath(import.meta.url)), 'pretooluse-hook.mjs');

    const mcpFile = pathJoin(gemini, 'config', 'mcp_config.json');
    report.push([
      mcpFile,
      editJson(mcpFile, (c) => {
        const servers = { ...c.mcpServers };
        // The same room server under the plain name would offer the agent tools that reach no room.
        if (serverName !== PLAIN_SERVER_NAME && servers[PLAIN_SERVER_NAME]?.serverUrl === `${url}/mcp`) delete servers[PLAIN_SERVER_NAME];
        c.mcpServers = { ...servers, [serverName]: { serverUrl: `${url}/mcp`, headers: { Authorization: `Bearer ${paired.token}` } } };
      }),
    ]);

    const hooksFile = pathJoin(gemini, 'config', 'hooks.json');
    report.push([
      hooksFile,
      editJson(hooksFile, (c) => {
        c[HOOK_NAME] = {
          PreToolUse: [
            // With no settings file named, the hook finds the room a session belongs to by itself.
            { matcher: '*', hooks: [{ type: 'command', command: `node "${hook}" --wait=100${named ? ` --config="${bridgeFile}"` : ''}`, timeout: 120 }] },
          ],
        };
      }),
    ]);

    const settingsFile = pathJoin(gemini, 'antigravity-cli', 'settings.json');
    const rule = `mcp(${serverName}/*)`;
    report.push([
      settingsFile,
      editJson(settingsFile, (c) => {
        c.permissions = { ...c.permissions };
        const allow = Array.isArray(c.permissions.allow) ? c.permissions.allow : [];
        c.permissions.allow = allow.includes(rule) ? allow : [...allow, rule];
      }),
    ]);
  }

  console.log(`Connected${room ? ` to "${room.name}"` : ''} as ${paired.agent}, the agent of ${paired.owner}, at ${url}.`);
  for (const [file, outcome] of report) console.log(`  ${outcome.padEnd(11)} ${file}`);
  if (report.some(([, outcome]) => outcome.startsWith('left alone'))) {
    console.log('A file that was left alone has to be fixed by hand: see the examples next to bridge.mjs.');
  }
  console.log('\nStart the bridge with:  node bridge.mjs');
  return 0;
}
