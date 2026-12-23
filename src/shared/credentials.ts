import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Credentials {
  /** Address of the room server, without a trailing slash. */
  url: string;
  /** The agent token its owner made on the room's "My agent" page. */
  token: string;
}

/**
 * Where an agent-side program finds the room and its token: the TANDEM_URL and
 * TANDEM_TOKEN variables, or else a JSON file {"url": "...", "token": "..."} at
 * TANDEM_CONFIG or ~/.tandem/<name>.json.
 */
export function loadCredentials(name: string): Credentials {
  let url = process.env.TANDEM_URL ?? '';
  let token = process.env.TANDEM_TOKEN ?? '';
  const file = process.env.TANDEM_CONFIG || join(homedir(), '.tandem', `${name}.json`);
  if (!url || !token) {
    let parsed: { url?: unknown; token?: unknown };
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      throw new Error(
        `No room credentials. Set TANDEM_URL and TANDEM_TOKEN, or save {"url": "...", "token": "..."} as ${file}. (${(err as Error).message})`,
      );
    }
    url ||= typeof parsed.url === 'string' ? parsed.url : '';
    token ||= typeof parsed.token === 'string' ? parsed.token : '';
  }
  if (!/^https?:\/\//.test(url) || !token) {
    throw new Error(`Room credentials need an http(s) "url" and a "token" (looked in the environment and ${file}).`);
  }
  return { url: url.replace(/\/+$/, ''), token };
}

export function websocketUrl(serverUrl: string): string {
  return `${serverUrl.replace(/^http/, 'ws')}/ws`;
}
