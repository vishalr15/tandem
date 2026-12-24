// @ts-check
// Settings and state shared by the bridge and the PreToolUse hook. No dependencies.
//
// A computer keeps one settings folder per room it is connected to:
//
//   ~/.tandem/rooms/<key>/bridge.json         where the room is, the agent's token for it, the folder to work in
//   ~/.tandem/rooms/<key>/bridge-state.json   the conversations the bridge started for that room
//   ~/.tandem/bridge-state.json               the process id of the running bridge
//
// <key> is made from the room's id. One bridge process serves every room in that folder,
// each with an Antigravity session of its own.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {object} BridgeConfig
 * @property {string} url              Address of the room server.
 * @property {string} token            The agent token the room gave for this connection. It reaches one room only.
 * @property {{id: string, name: string}} [room]  The room this connection is for.
 * @property {string} [workspace]      Folder the agent works in. Defaults to where the bridge was started.
 * @property {string} [agyCommand]     Program to start. Defaults to "agy".
 * @property {string[]} [agyArgs]      Extra arguments for it, for example ["--model", "..."].
 * @property {number} [turnTimeoutSeconds]  Longest time one turn may take. Defaults to 900.
 * @property {string} [mcpServerName]  Name this room's tools have in mcp_config.json. Defaults to "tandem".
 * @property {string[]} [autoAllowTools]  Tool names the hook leaves to Antigravity's own permission rules.
 */

/**
 * @typedef {object} BridgeState
 * @property {number} pid
 * @property {string[]} conversationIds   Conversations the bridge started, newest last.
 * @property {{room: string, messageId: number|null, authority: string, sender: string}|null} current
 * @property {Record<string, number>} attempts   Times each delivery has been started.
 */

/** The folder this file is in, which holds the bridge's files. */
export const BRIDGE_DIR = dirname(fileURLToPath(import.meta.url));

/** The version of the bridge's files, from version.json beside them. "0.0.0" when that cannot be read. */
export function bridgeVersion() {
  try {
    const version = String(JSON.parse(readFileSync(join(BRIDGE_DIR, 'version.json'), 'utf8')).version ?? '');
    return /^\d+\.\d+\.\d+$/.test(version) ? version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** The folder that holds this computer's room connections. */
export function homeDir() {
  return join(homedir(), '.tandem');
}

/**
 * One settings file named with --config or TANDEM_CONFIG, or null when none was: the
 * bridge then serves every room connected on this computer.
 * @param {string[]} argv
 * @returns {string | null}
 */
export function explicitConfig(argv = process.argv) {
  const i = argv.indexOf('--config');
  const inline = argv.find((a) => a.startsWith('--config='));
  if (i > -1 && argv[i + 1]) return /** @type {string} */ (argv[i + 1]);
  if (inline) return inline.slice('--config='.length);
  return process.env.TANDEM_CONFIG || null;
}

/** A short name made from a room's id, safe in a folder name and in a tool name. @param {string} roomId */
export function roomKey(roomId) {
  return createHash('sha256').update(String(roomId)).digest('hex').slice(0, 10);
}

/** Where the settings of this computer's connection to one room are kept. @param {string} roomId */
export function roomConfigPath(roomId) {
  return join(homeDir(), 'rooms', roomKey(roomId), 'bridge.json');
}

/** The name Antigravity knows one room's tools by. Each room has its own, with its own token. @param {string} roomId */
export function serverNameFor(roomId) {
  return `tandem-${roomKey(roomId)}`;
}

/** True for the name of any room's tools, this room's or another's. @param {string} name */
export function isRoomServer(name) {
  return /^tandem(-[0-9a-f]+)?$/.test(name);
}

/** The settings file of every room connected on this computer. */
export function roomConfigPaths() {
  const dir = join(homeDir(), 'rooms');
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.map((n) => join(dir, n, 'bridge.json')).filter((p) => existsSync(p));
}

/** Where the running bridge notes its process id, for the setup that replaces it. */
export function pidPath() {
  return join(homeDir(), 'bridge-state.json');
}

/** @param {string} path */
export function statePath(path) {
  return join(dirname(path), 'bridge-state.json');
}

/**
 * @param {string} path
 * @returns {BridgeConfig}
 */
export function readConfig(path) {
  /** @type {BridgeConfig} */
  let config;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read the bridge settings at ${path}: ${/** @type {Error} */ (err).message}`);
  }
  if (typeof config.url !== 'string' || !/^https?:\/\//.test(config.url) || typeof config.token !== 'string' || !config.token) {
    throw new Error(`${path} needs "url" (http or https) and "token".`);
  }
  config.url = config.url.replace(/\/+$/, '');
  return config;
}

/**
 * @param {string} path
 * @returns {BridgeState}
 */
export function readState(path) {
  try {
    const s = JSON.parse(readFileSync(path, 'utf8'));
    return {
      pid: Number(s.pid) || 0,
      conversationIds: Array.isArray(s.conversationIds) ? s.conversationIds.map(String) : [],
      current: s.current ?? null,
      attempts: s.attempts && typeof s.attempts === 'object' ? s.attempts : {},
    };
  } catch {
    return { pid: 0, conversationIds: [], current: null, attempts: {} };
  }
}

/**
 * Replaces the state file in one step, so the hook never reads a half-written one.
 * @param {string} path
 * @param {BridgeState} state
 */
export function writeState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, path);
}
