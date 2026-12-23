import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { AGENT_IDLE_HOURS } from './core.js';

/** Where Claude adds a plugin marketplace from: a GitHub repository as owner/name, or an https address. */
const PLUGIN_MARKETPLACE_PATTERN = /^([\w.-]+\/[\w.-]+|https:\/\/[^\s"'<>]+)$/;

/** Settings read from the environment, shared by the server and the admin command. */
export function loadConfig() {
  const dbPath = resolve(process.env.DB_PATH ?? 'data/tandem.db');
  mkdirSync(dirname(dbPath), { recursive: true });
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '127.0.0.1';
  const publicUrl = (process.env.PUBLIC_URL ?? '').replace(/\/+$/, '') || null;
  const agentIdleHours = Number(process.env.AGENT_IDLE_HOURS?.trim() || AGENT_IDLE_HOURS);
  if (!Number.isFinite(agentIdleHours) || agentIdleHours < 0) {
    throw new Error('AGENT_IDLE_HOURS has to be a number of hours, or 0 to never disconnect an idle agent.');
  }
  const pluginMarketplace = process.env.PLUGIN_MARKETPLACE?.trim() || null;
  if (pluginMarketplace && !PLUGIN_MARKETPLACE_PATTERN.test(pluginMarketplace)) {
    throw new Error('PLUGIN_MARKETPLACE has to be a GitHub repository written as owner/name, or an https address.');
  }
  return {
    agentIdleHours,
    pluginMarketplace,
    dbPath,
    port,
    host,
    publicUrl,
    baseUrl: publicUrl ?? `http://localhost:${port}`,
  };
}
