import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';
import { createApp, type App } from '../src/server/app.js';
import { AGENT_RUN_LIMIT } from '../src/server/core.js';
import type { OAuthConfig } from '../src/server/oauth.js';

/** A socket whose events can be awaited one condition at a time. */
export class Feed {
  readonly events: any[] = [];
  private watchers = new Set<() => void>();

  constructor(readonly ws: WebSocket) {
    ws.on('message', (data) => {
      this.events.push(JSON.parse(String(data)));
      for (const w of this.watchers) w();
    });
  }

  /** Resolves with the first event, past or future, that matches. */
  waitFor(match: (e: any) => boolean, ms = 5000): Promise<any> {
    return new Promise((resolve, reject) => {
      const check = () => {
        const found = this.events.find(match);
        if (!found) return false;
        clearTimeout(timer);
        this.watchers.delete(check);
        resolve(found);
        return true;
      };
      const timer = setTimeout(() => {
        this.watchers.delete(check);
        reject(new Error(`no matching event within ${ms} ms; saw ${JSON.stringify(this.events.map((e) => e.type))}`));
      }, ms);
      if (!check()) this.watchers.add(check);
    });
  }

  close(): void {
    this.ws.terminate();
  }
}

/** Plays a signed-in person's browser: it keeps the session cookie and sends the page's Origin. */
export class Browser {
  private jar = new Map<string, string>();

  constructor(readonly url: string) {}

  get cookie(): string {
    return [...this.jar].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  private keepCookies(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [name, value = ''] = pair!.split('=');
      if (/max-age=0/i.test(line)) this.jar.delete(name!);
      else this.jar.set(name!, value);
    }
  }

  async api(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(this.url + path, {
      method,
      headers: {
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(method === 'GET' ? {} : { Origin: this.url, 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.keepCookies(res);
    return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
  }

  /** Opens an address on the room server the way a top-level navigation does, without following redirects. */
  async visit(address: string): Promise<{ status: number; location: string }> {
    const res = await fetch(address, { redirect: 'manual', headers: this.cookie ? { Cookie: this.cookie } : {} });
    this.keepCookies(res);
    return { status: res.status, location: res.headers.get('location') ?? '' };
  }

  async join(inviteUrl: string, fields: { name?: string; roomName?: string } = {}) {
    const token = inviteUrl.split('#')[1]!;
    const res = await this.api('POST', '/api/join', { token, ...fields });
    if (res.status !== 200) throw new Error(`join failed: ${JSON.stringify(res.body)}`);
    return res.body.me as { id: string; name: string };
  }

  async socket(origin = this.url): Promise<Feed> {
    const ws = new WebSocket(`${this.url.replace('http', 'ws')}/ws`, { headers: { Cookie: this.cookie, Origin: origin } });
    const feed = new Feed(ws);
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    await feed.waitFor((e) => e.type === 'hello');
    return feed;
  }
}

export async function agentSocket(url: string, token: string): Promise<Feed> {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws`);
  const feed = new Feed(ws);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  ws.send(JSON.stringify({ type: 'auth', token }));
  await feed.waitFor((e) => e.type === 'hello');
  return feed;
}

export interface Live {
  app: App;
  url: string;
  dir: string;
  roomId: string;
  tara: Browser;
  sam: Browser;
  /** Agent tokens: Tara's "tara-claude" and Sam's "sam-agy". */
  tokens: { claude: string; agy: string };
  close(): Promise<void>;
}

/** A running server on a free port with two people signed in over HTTP, each owning one agent. */
export async function startLive(
  oauth?: OAuthConfig,
  opts: { signInEmails?: string[]; contactEmail?: string; pluginMarketplace?: string; bridgeDir?: string } = {},
): Promise<Live> {
  const dir = mkdtempSync(join(tmpdir(), 'tandem-test-'));
  const app = createApp({
    dbPath: join(dir, 'room.db'),
    oauth,
    signInEmails: opts.signInEmails,
    contactEmail: opts.contactEmail,
    pluginMarketplace: opts.pluginMarketplace,
    bridgeDir: opts.bridgeDir,
    staticDir: resolve('test/fixtures/static'),
  });
  const port = await app.listen(0);
  const url = `http://127.0.0.1:${port}`;

  const tara = new Browser(url);
  await tara.join(`${url}/join#${app.svc.ensureSetupInvite()}`, { name: 'Tara', roomName: 'Workshop' });
  const roomId = (await tara.api('GET', '/api/me')).body.rooms[0].id as string;

  const sam = new Browser(url);
  await sam.join((await tara.api('POST', `/api/rooms/${roomId}/invites`, {})).body.url, { name: 'Sam' });

  const claude = (await tara.api('POST', '/api/agents', { name: 'tara-claude', room: roomId })).body.token as string;
  const agy = (await sam.api('POST', '/api/agents', { name: 'sam-agy', room: roomId })).body.token as string;

  return {
    app,
    url,
    dir,
    roomId,
    tara,
    sam,
    tokens: { claude, agy },
    async close() {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * The two agents talk among themselves long enough that the next mention from one to the
 * other waits for its owner's OK.
 */
export function agentsTalkAtLength(live: Live): void {
  const claude = live.app.svc.agentForToken(live.tokens.claude)!.agent;
  const agy = live.app.svc.agentForToken(live.tokens.agy)!.agent;
  for (let i = 0; i < AGENT_RUN_LIMIT; i++) live.app.svc.postMessage(i % 2 ? agy : claude, live.roomId, `step ${i + 1} done`);
}

export async function say(who: Browser, roomId: string, text: string): Promise<number> {
  const res = await who.api('POST', `/api/rooms/${roomId}/messages`, { text });
  if (res.status !== 200) throw new Error(`could not post: ${JSON.stringify(res.body)}`);
  return res.body.message.id;
}

/** Polls until `read` returns something truthy. */
export async function eventually<T>(read: () => Promise<T | undefined | null | false>, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > end) throw new Error(`condition not met within ${ms} ms`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

export async function roomTexts(who: Browser, roomId: string): Promise<{ from: string | null; text: string }[]> {
  const res = await who.api('GET', `/api/rooms/${roomId}/messages`);
  return res.body.messages.map((m: any) => ({ from: m.sender?.name ?? null, text: m.text }));
}
