import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentSession, Client } from './core.js';

/**
 * The programs that connect an agent report which of them they are and their version. The
 * room knows the version of each that it ships with, so an owner can be told when the
 * program behind a connection is older.
 */

/** The programs that report themselves, by the name each reports. */
export const PROGRAMS = ['claude-plugin', 'antigravity-bridge'] as const;
export type Program = (typeof PROGRAMS)[number];

/**
 * The version of the Claude plugin that goes with this server: the one in the plugin's
 * manifest, integrations/claude-app/.claude-plugin/plugin.json. The plugin's files are not
 * part of the running server, so its version is written here as well.
 */
export const CLAUDE_PLUGIN_VERSION = '0.8.1';

/** The newest version of each program, as this server ships it. Null: not known here. */
export type Latest = Record<Program, string | null>;

const VERSION = /^\d+\.\d+\.\d+$/;

/** A version as a program reports it, or null when it is not three numbers with dots. */
export function cleanVersion(raw: unknown): string | null {
  const text = String(raw ?? '').trim();
  return VERSION.test(text) ? text : null;
}

export function isProgram(name: unknown): name is Program {
  return (PROGRAMS as readonly string[]).includes(String(name));
}

/** True when version `a` comes before version `b`. */
export function isOlder(a: string, b: string): boolean {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (x[i]! !== y[i]!) return x[i]! < y[i]!;
  }
  return false;
}

function versionIn(file: string): string | null {
  try {
    return cleanVersion((JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown }).version);
  } catch {
    return null;
  }
}

/** The versions this server ships: the bridge's from version.json among its files, and the Claude plugin's. */
export function readLatest(bridgeDir: string): Latest {
  return {
    'antigravity-bridge': versionIn(join(bridgeDir, 'version.json')),
    'claude-plugin': CLAUDE_PLUGIN_VERSION,
  };
}

/** What an owner is told about a program of their agent's that is older than the newest. */
export interface UpdateNeeded {
  program: Program;
  /** The version it runs, or null for a program from before it reported one. */
  from: string | null;
  to: string;
  /** True when the program fetches the new version itself once its owner says so. */
  selfUpdate: boolean;
  /** The connection it speaks through and that connection's room, or null when none is connected now. */
  sessionId: string | null;
  roomId: string | null;
  /** The name its connection has or had: a project folder for Claude, a computer for the bridge. */
  label: string | null;
}

/**
 * Whether the program behind a connection is older than the newest. A connection that has
 * never said what runs it is taken for what its agent's owner picked, a Claude one by the
 * name the plugin gives its connections. One made with a token by hand is left alone.
 */
export function updateNeeded(agent: { client: Client | null }, s: AgentSession, latest: Latest): UpdateNeeded | null {
  const program: Program | null = isProgram(s.program)
    ? s.program
    : s.label === 'token'
      ? null
      : /\(Claude\)$/.test(s.label)
        ? 'claude-plugin'
        : agent.client === 'antigravity'
          ? 'antigravity-bridge'
          : null;
  const to = program ? latest[program] : null;
  if (!program || !to) return null;
  const from = cleanVersion(s.programVersion);
  if (from && !isOlder(from, to)) return null;
  return { program, from, to, selfUpdate: program === 'antigravity-bridge' && from !== null, sessionId: s.id, roomId: s.roomId, label: s.label };
}

/**
 * Every program of an agent's that is older than the newest. While the agent has
 * connections, those are what it runs on, and each is judged by what it says. With none, the
 * room goes by where its owner says it runs, or by what it last ran on when they have not
 * said: an older version it remembers, or, for an agent that was connected once and never
 * said what ran it, a program from before programs said so, which is older than any that does.
 */
export function updatesFor(
  agent: { client: Client | null },
  sessions: AgentSession[],
  remembered: { program: string; version: string; label: string }[],
  wasConnected: boolean,
  latest: Latest,
): UpdateNeeded[] {
  if (sessions.length) return sessions.flatMap((s) => updateNeeded(agent, s, latest) ?? []);
  const said: Program[] =
    agent.client === 'claude'
      ? ['claude-plugin']
      : agent.client === 'antigravity'
        ? ['antigravity-bridge']
        : agent.client === null
          ? remembered.map((r) => r.program).filter(isProgram)
          : [];
  const out: UpdateNeeded[] = [];
  for (const program of said) {
    const to = latest[program];
    const last = remembered.find((r) => r.program === program);
    const from = last ? cleanVersion(last.version) : null;
    if (!to || (from && !isOlder(from, to)) || (!last && !wasConnected)) continue;
    out.push({ program, from, to, selfUpdate: false, sessionId: null, roomId: null, label: last?.label || null });
  }
  return out;
}
