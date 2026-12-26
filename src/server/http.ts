import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { BRIDGE_FILES, setupPage, setupPageUrl, unixScript, windowsScript } from './bridge-setup.js';
import { RoomError, type RoomService, type User } from './core.js';
import { cleanName, detectType, FILE_LIMITS, type FileStore } from './files.js';
import { handleMcpRequest, runAgentTool } from './mcp.js';
import { isProviderName, type OAuth } from './oauth.js';
import { cleanVersion, isProgram, type Latest } from './versions.js';
import { activityView, AGENT_RULES, agentViewForOwner, approvalViewForAgent, approvalViewForOwner, deliveryView, fileView, messageViewForPerson, pictureOf, resolveRoomForAgent, roomSummary, userView } from './views.js';
import type { Hub } from './ws.js';

export const SESSION_COOKIE = 'ar_session';
const OAUTH_COOKIE = 'ar_oauth';
const BODY_LIMIT = 256 * 1024;
const LONG_POLL_MAX_SECONDS = 50;
/** A waiting request answered this much later than it asked for goes to the log: the server could not keep up. */
const LATE_ANSWER_MS = 5000;

/** The addresses of rooms and pages inside the app (web/src/lib/address.ts), which are all the one page. */
const APP_PLACE = /^\/(?:room\/[A-Za-z0-9_-]+|approvals|archived|settings)\/?$/;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

export interface HttpDeps {
  svc: RoomService;
  hub: () => Hub;
  oauth: OAuth;
  /** Email addresses allowed to make a new account by signing in. Empty: any account may. */
  signInEmails: string[];
  files: FileStore;
  /** The address people and agents use to reach the server, for example https://room.example.com. */
  publicUrl: string | null;
  staticDir: string;
  /** Where people ask the room's owner about their data, shown on the privacy page. Null: a plain line instead. */
  contactEmail?: string | null;
  /** Hours without activity before an agent's computer is disconnected, for the page to say. 0: never. */
  agentIdleHours: number;
  /** Where people install the Claude plugin from, for the page to show. Null: the page names no source. */
  pluginMarketplace: string | null;
  /** Folder holding the Antigravity bridge's files, which setup scripts download. */
  bridgeDir: string;
  /** The newest version of each program that connects an agent, as this server ships it. */
  latest: Latest;
}

interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  body: Record<string, unknown>;
  params: string[];
}

type Handler = (c: Ctx) => void | Promise<void>;

/** A route whose handler reads the request body itself, as raw bytes. */
interface RouteOptions {
  raw?: boolean;
}

export function cookieValue(req: IncomingMessage, name: string): string {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

/** True unless the request names an Origin other than the host it was sent to. */
export function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function bearer(req: IncomingMessage): string {
  const h = req.headers.authorization ?? '';
  return h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : '';
}

function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const text = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(text);
}

/** Says when a request's caller has hung up, or has its answer. */
function goneSignal(res: ServerResponse): AbortSignal {
  const left = new AbortController();
  if (res.destroyed) left.abort();
  res.once('close', () => left.abort());
  return left.signal;
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.method === 'GET' || req.method === 'HEAD') return {};
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > BODY_LIMIT) throw new RoomError(413, 'too_large', 'The request is too large.');
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
    throw new RoomError(415, 'json_only', 'Send JSON with Content-Type: application/json.');
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
  } catch {
    /* handled below */
  }
  throw new RoomError(400, 'bad_json', 'The request body is not a JSON object.');
}

/** Text made safe to put inside HTML. */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** The request body as bytes, refused past `limit` bytes. */
async function readRaw(req: IncomingMessage, limit: number): Promise<Buffer> {
  const tooLarge = () =>
    new RoomError(413, 'too_large', `Files are at most ${Math.round(limit / (1024 * 1024))} MB.`);
  if (Number(req.headers['content-length'] ?? 0) > limit) throw tooLarge();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw tooLarge();
    chunks.push(chunk as Buffer);
  }
  if (!size) throw new RoomError(400, 'empty', 'The file is empty.');
  return Buffer.concat(chunks);
}

function fileName(req: IncomingMessage): string {
  const raw = String(req.headers['x-file-name'] ?? '');
  try {
    return cleanName(decodeURIComponent(raw));
  } catch {
    return cleanName(raw);
  }
}

export function createRequestHandler(deps: HttpDeps) {
  const { svc } = deps;

  const isHttps = (req: IncomingMessage) =>
    deps.publicUrl ? deps.publicUrl.startsWith('https://') : req.headers['x-forwarded-proto'] === 'https';
  const baseUrl = (req: IncomingMessage) =>
    deps.publicUrl ?? `${isHttps(req) ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`;

  const personOf = (req: IncomingMessage) => svc.userForSession(cookieValue(req, SESSION_COOKIE));

  /** The signed-in person. Requests that change something must also come from this site. */
  function requirePerson(c: Ctx): User {
    const person = personOf(c.req);
    if (!person) throw new RoomError(401, 'signed_out', 'You are signed out. Open your invite or device link.');
    if (c.req.method !== 'GET' && !sameOrigin(c.req)) {
      throw new RoomError(403, 'cross_site', 'This request came from another site.');
    }
    return person;
  }

  /** The agent behind a request, as the connection it came through, which counts as online. */
  function requireComputer(c: Ctx): { agent: User; sessionId: string } {
    const found = svc.agentForToken(bearer(c.req));
    if (!found) {
      throw new RoomError(401, 'bad_token', 'This agent is not connected: the room ended its connection, or the token is wrong.');
    }
    svc.touchSession(found.sessionId);
    deps.hub().touch(found.agent, found.sessionId, found.roomId);
    // A program says which it is and its version with each request: "claude-plugin/1.2.3".
    const [program, version] = String(c.req.headers['x-tandem-program'] ?? '').split('/');
    const clean = cleanVersion(version);
    if (isProgram(program) && clean) svc.noteProgram(found.sessionId, program, clean);
    return found;
  }

  /** The agent behind a request that does something, which keeps its connection from counting as idle. */
  function requireAgent(c: Ctx): User {
    const { agent, sessionId } = requireComputer(c);
    svc.markActive(sessionId);
    return agent;
  }

  /** Stores an upload's bytes and records it; the bytes go again if recording fails. */
  function storeUpload(uploader: User, bytes: Buffer, name: string, purpose: 'message' | 'avatar', roomId: string | null) {
    const type = detectType(name, bytes);
    if (purpose === 'avatar' && type.kind !== 'image') {
      throw new RoomError(415, 'bad_type', 'A profile photo has to be a PNG, JPEG, GIF or WebP image.');
    }
    const stored = deps.files.put(bytes);
    try {
      return svc.addFile(uploader, {
        id: stored.id,
        purpose,
        roomId,
        name,
        mime: type.mime,
        kind: type.kind,
        size: bytes.length,
        sha256: stored.sha256,
      });
    } catch (err) {
      deps.files.remove(stored.id);
      throw err;
    }
  }

  const isOnline = (id: string) => deps.hub().isOnline(id);
  /** A person is online or not; an agent is online in the rooms it has a live connection to. */
  const isOnlineIn = (u: User, roomId: string) => (u.kind === 'agent' ? deps.hub().isAgentOnlineIn(u.id, roomId) : isOnline(u.id));
  const isSessionOnline = (id: string) => deps.hub().isSessionOnline(id);
  const agentView = (a: User) => agentViewForOwner(svc, a, isOnline, isSessionOnline, deps.latest);

  function setCookie(c: Ctx, name: string, value: string, path: string, maxAgeSeconds: number): void {
    const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
    if (isHttps(c.req)) parts.push('Secure');
    c.res.appendHeader('Set-Cookie', parts.join('; '));
  }

  const YEAR_SECONDS = 365 * 24 * 60 * 60;
  const setSession = (c: Ctx, token: string, maxAgeSeconds = YEAR_SECONDS) =>
    setCookie(c, SESSION_COOKIE, token, '/', maxAgeSeconds);

  function redirect(c: Ctx, location: string): void {
    c.res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
    c.res.end();
  }

  function providerOf(c: Ctx) {
    const name = c.params[0] ?? '';
    if (!isProviderName(name)) throw new RoomError(404, 'no_provider', 'No such sign-in provider.');
    return name;
  }

  const routes: [method: string, pattern: RegExp, handler: Handler, options?: RouteOptions][] = [
    // ---- signing in
    ['POST', /^\/api\/invites\/peek$/, (c) => sendJson(c.res, 200, svc.peekInvite(str(c.body.token)))],
    [
      'POST',
      /^\/api\/join$/,
      (c) => {
        if (!sameOrigin(c.req)) throw new RoomError(403, 'cross_site', 'This request came from another site.');
        const { user, sessionToken, roomId } = svc.redeemInvite(
          str(c.body.token),
          { name: str(c.body.name), roomName: str(c.body.roomName) },
          { user: personOf(c.req) },
        );
        setSession(c, sessionToken);
        sendJson(c.res, 200, { me: userView(svc, user), roomId });
      },
    ],

    // ---- setting up the Antigravity bridge from a connect link
    [
      'GET',
      /^\/connect\/antigravity\/(art_[\w-]+)(?:\/(setup\.ps1|setup\.sh))?$/,
      (c) => {
        const ticket = c.params[0]!;
        let peek: { agent: string; owner: string; room: string };
        try {
          peek = svc.peekPairTicket(ticket);
        } catch (err) {
          if (!(err instanceof RoomError)) throw err;
          sendText(c.res, 404, `${err.message}\nMake a new link in the room, with the connect button at its top.\n`);
          return;
        }
        const target = { room: baseUrl(c.req), roomName: peek.room, ticket, agent: peek.agent, owner: peek.owner };
        const kind = c.params[1];
        sendText(c.res, 200, kind === 'setup.ps1' ? windowsScript(target) : kind === 'setup.sh' ? unixScript(target) : setupPage(target));
      },
    ],
    [
      'GET',
      /^\/connect\/antigravity\/(art_[\w-]+)\/files\/([\w.-]+)$/,
      async (c) => {
        const [ticket, name] = c.params as [string, string];
        if (!(BRIDGE_FILES as readonly string[]).includes(name)) throw new RoomError(404, 'not_found', 'No such file.');
        svc.peekPairTicket(ticket);
        const bytes = await readFile(join(deps.bridgeDir, name));
        c.res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        c.res.end(bytes);
      },
    ],

    // ---- signing in with Google or GitHub
    [
      'GET',
      /^\/api\/auth\/providers$/,
      (c) => sendJson(c.res, 200, { providers: deps.oauth.enabled(), restricted: deps.signInEmails.length > 0 }),
    ],
    [
      'POST',
      /^\/api\/auth\/(\w+)\/start$/,
      (c) => {
        if (!sameOrigin(c.req)) throw new RoomError(403, 'cross_site', 'This request came from another site.');
        const provider = providerOf(c);
        const invite = str(c.body.invite);
        let intent: Parameters<OAuth['begin']>[2] = { kind: 'signin' };
        if (c.body.link) {
          intent = { kind: 'link', userId: requirePerson(c).id };
        } else if (invite) {
          svc.peekInvite(invite);
          intent = { kind: 'join', invite, name: str(c.body.name), roomName: str(c.body.roomName) };
        }
        const { url, state } = deps.oauth.begin(provider, `${baseUrl(c.req)}/auth/${provider}/callback`, intent);
        // The provider sends the browser back with this state; the cookie proves it is the browser that asked.
        setCookie(c, OAUTH_COOKIE, state, '/auth', 600);
        sendJson(c.res, 200, { url });
      },
    ],
    [
      'GET',
      /^\/auth\/(\w+)\/callback$/,
      async (c) => {
        const provider = providerOf(c);
        const state = c.url.searchParams.get('state') ?? '';
        const expected = cookieValue(c.req, OAUTH_COOKIE);
        setCookie(c, OAUTH_COOKIE, '', '/auth', 0);
        try {
          if (c.url.searchParams.get('error')) throw new RoomError(400, 'cancelled', 'The sign-in was cancelled.');
          if (!state || state !== expected) {
            throw new RoomError(400, 'bad_state', 'This sign-in was not started in this browser.');
          }
          const { intent, identity } = await deps.oauth.finish(provider, state, c.url.searchParams.get('code') ?? '');
          if (intent.kind === 'link') {
            const me = personOf(c.req);
            if (!me || me.id !== intent.userId) throw new RoomError(401, 'signed_out', 'You are signed out.');
            svc.linkIdentity(me, identity);
            redirect(c, '/?auth=linked');
            return;
          }
          if (intent.kind === 'join') {
            const joined = svc.redeemInvite(
              intent.invite,
              { name: intent.name, roomName: intent.roomName },
              { user: personOf(c.req), identity },
            );
            setSession(c, joined.sessionToken);
            // The page opens on the room the invite was for.
            redirect(c, joined.roomId ? `/?room=${encodeURIComponent(joined.roomId)}` : '/');
            return;
          }
          const known = svc.userForIdentity(identity.provider, identity.subject);
          if (!known && deps.signInEmails.length && !(identity.email && deps.signInEmails.includes(identity.email))) {
            throw new RoomError(403, 'not_allowed', 'This account may not make an account here.');
          }
          const { sessionToken } = svc.signInWithIdentity(identity);
          setSession(c, sessionToken);
          redirect(c, '/');
        } catch (err) {
          if (!(err instanceof RoomError)) console.error(`sign-in with ${provider} failed`, err);
          redirect(c, `/?auth=${err instanceof RoomError ? err.code : 'failed'}`);
        }
      },
    ],
    [
      'POST',
      /^\/api\/identities\/(\w+)\/unlink$/,
      (c) => {
        svc.unlinkIdentities(requirePerson(c), providerOf(c));
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      'POST',
      /^\/api\/logout$/,
      (c) => {
        requirePerson(c);
        svc.endSession(cookieValue(c.req, SESSION_COOKIE));
        setSession(c, '', 0);
        sendJson(c.res, 200, { ok: true });
      },
    ],

    // ---- people
    [
      'GET',
      /^\/api\/me$/,
      (c) => {
        const me = requirePerson(c);
        sendJson(c.res, 200, {
          me: { ...userView(svc, me), onboarded: me.onboardedAt !== null },
          rooms: svc.roomsFor(me).map((r) => roomSummary(svc, me, r)),
          agents: svc.agentsOf(me.id).map(agentView),
          approvals: svc.approvalsForOwner(me.id).map((a) => approvalViewForOwner(svc, a)),
          identities: svc.identitiesOf(me.id),
          agentIdleHours: deps.agentIdleHours,
          pluginMarketplace: deps.pluginMarketplace,
          latest: deps.latest,
        });
      },
    ],
    [
      'PATCH',
      /^\/api\/me$/,
      (c) => {
        const me = svc.updateProfile(requirePerson(c), {
          name: typeof c.body.name === 'string' ? c.body.name : undefined,
          description: typeof c.body.description === 'string' ? c.body.description : undefined,
        });
        sendJson(c.res, 200, { me: userView(svc, me) });
      },
    ],
    [
      'POST',
      /^\/api\/me\/avatar$/,
      async (c) => {
        const me = requirePerson(c);
        svc.checkUploadRate(me);
        const file = storeUpload(me, await readRaw(c.req, FILE_LIMITS.avatarBytes), fileName(c.req), 'avatar', null);
        sendJson(c.res, 200, { avatarUrl: userView(svc, svc.setAvatar(me, me.id, file.id)).avatarUrl });
      },
      { raw: true },
    ],
    [
      'POST',
      /^\/api\/me\/onboarded$/,
      (c) => {
        svc.markOnboarded(requirePerson(c));
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      'GET',
      /^\/api\/people$/,
      (c) => {
        const me = requirePerson(c);
        sendJson(c.res, 200, { people: svc.peopleKnownTo(me).map((u) => userView(svc, u)) });
      },
    ],
    [
      'POST',
      /^\/api\/rooms$/,
      (c) => {
        const me = requirePerson(c);
        const room = svc.createRoom(me, str(c.body.name), str(c.body.description));
        sendJson(c.res, 200, { room: roomSummary(svc, me, room) });
      },
    ],
    [
      'GET',
      /^\/api\/rooms\/([\w-]+)$/,
      (c) => {
        const me = requirePerson(c);
        const roomId = c.params[0]!;
        if (!svc.canAccessRoom(me, roomId)) throw new RoomError(404, 'no_room', 'No such room.');
        const room = svc.getRoom(roomId)!;
        sendJson(c.res, 200, {
          room: roomSummary(svc, me, room),
          members: svc.membersOf(roomId).map((u) => ({ ...userView(svc, u), online: isOnlineIn(u, roomId), client: u.client })),
          typing: svc.typingIn(roomId),
          /** What each agent is doing here now, by agent id. */
          activity: Object.fromEntries(Object.entries(svc.activityIn(roomId)).map(([id, a]) => [id, activityView(svc, a)])),
        });
      },
    ],
    [
      'PATCH',
      /^\/api\/rooms\/([\w-]+)$/,
      (c) => {
        const me = requirePerson(c);
        const room = svc.updateRoom(me, c.params[0]!, {
          name: typeof c.body.name === 'string' ? c.body.name : undefined,
          description: typeof c.body.description === 'string' ? c.body.description : undefined,
        });
        sendJson(c.res, 200, { room: roomSummary(svc, me, room) });
      },
    ],
    [
      'POST',
      /^\/api\/rooms\/([\w-]+)\/(archive|mute)$/,
      (c) => {
        const flag = c.params[1] === 'archive' ? 'archived' : 'muted';
        const on = c.body[flag] !== false;
        svc.setRoomFlag(requirePerson(c), c.params[0]!, flag, on);
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      // How the requests of the person's own agent are answered in this room: "ask" or "auto".
      'POST',
      /^\/api\/rooms\/([\w-]+)\/approval-mode$/,
      (c) => {
        const me = requirePerson(c);
        const mode = str(c.body.mode);
        if (mode !== 'ask' && mode !== 'auto') throw new RoomError(400, 'bad_mode', 'The mode is "ask" or "auto".');
        svc.setApprovalMode(me, c.params[0]!, mode);
        sendJson(c.res, 200, { mode });
      },
    ],
    [
      'POST',
      /^\/api\/rooms\/([\w-]+)\/leave$/,
      (c) => {
        svc.leaveRoom(requirePerson(c), c.params[0]!);
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      'POST',
      /^\/api\/rooms\/([\w-]+)\/read$/,
      (c) => {
        svc.markRead(requirePerson(c), c.params[0]!, Number(c.body.lastId));
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      'POST',
      /^\/api\/rooms\/([\w-]+)\/members$/,
      (c) => {
        svc.addPerson(requirePerson(c), c.params[0]!, str(c.body.userId));
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      'POST',
      /^\/api\/direct$/,
      (c) => {
        const me = requirePerson(c);
        sendJson(c.res, 200, { room: roomSummary(svc, me, svc.openDirect(me, str(c.body.userId))) });
      },
    ],
    [
      'POST',
      /^\/api\/files$/,
      async (c) => {
        const me = requirePerson(c);
        const roomId = c.url.searchParams.get('room') ?? '';
        if (!svc.canAccessRoom(me, roomId)) throw new RoomError(404, 'no_room', 'No such room, or you are not a member of it.');
        svc.checkUploadRate(me);
        const file = storeUpload(me, await readRaw(c.req, FILE_LIMITS.messageBytes), fileName(c.req), 'message', roomId);
        sendJson(c.res, 200, { file: fileView(file) });
      },
      { raw: true },
    ],
    [
      // A file, for a signed-in person or an agent token that may read it.
      'GET',
      /^\/files\/([\w-]+)(?:\/[^/]*)?$/,
      (c) => {
        const viewer = personOf(c.req) ?? svc.agentForToken(bearer(c.req))?.agent ?? null;
        if (!viewer) throw new RoomError(401, 'signed_out', 'Sign in to see this file.');
        const f = svc.getFile(c.params[0]!);
        if (!f || !svc.canReadFile(viewer, f)) throw new RoomError(404, 'not_found', 'No such file.');
        const bytes = deps.files.read(f.id);
        if (c.url.searchParams.get('as') === 'base64') {
          // For an agent's program that can read an answer only as text.
          if (viewer.kind !== 'agent') throw new RoomError(400, 'bad_request', 'Only an agent\'s program asks for a file as base64.');
          if (f.size > FILE_LIMITS.base64Bytes) {
            throw new RoomError(413, 'too_large', 'This file is too large to send as text. Its owner can open it in the room.');
          }
          sendJson(c.res, 200, { id: f.id, name: f.name, mime: f.mime, size: f.size, base64: bytes.toString('base64') });
          return;
        }
        const inline = (f.kind === 'image' || f.mime === 'application/pdf') && c.url.searchParams.get('download') !== '1';
        const type = f.mime.startsWith('text/') || f.mime === 'application/json' ? 'text/plain; charset=utf-8' : f.mime;
        c.res.writeHead(200, {
          'Content-Type': type,
          'Content-Length': String(bytes.length),
          'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
          // Whatever a file holds, it runs nothing here.
          'Content-Security-Policy': f.mime === 'application/pdf' ? "default-src 'none'; object-src 'self'" : "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Cache-Control': 'private, max-age=86400',
          ETag: `"${f.sha256}"`,
        });
        c.res.end(c.req.method === 'HEAD' ? undefined : bytes);
      },
      { raw: true },
    ],
    [
      'GET',
      /^\/api\/rooms\/([\w-]+)\/messages$/,
      (c) => {
        const me = requirePerson(c);
        const page = svc.history(me, c.params[0]!, {
          before: Number(c.url.searchParams.get('before')) || undefined,
          limit: Number(c.url.searchParams.get('limit')) || undefined,
        });
        sendJson(c.res, 200, { messages: page.map((m) => messageViewForPerson(svc, m)) });
      },
    ],
    [
      'POST',
      /^\/api\/rooms\/([\w-]+)\/messages$/,
      (c) => {
        const replyTo = typeof c.body.replyTo === 'number' ? c.body.replyTo : null;
        const files = Array.isArray(c.body.files) ? c.body.files.map(String) : [];
        const m = svc.postMessage(requirePerson(c), c.params[0]!, str(c.body.text), { replyTo, files });
        sendJson(c.res, 200, { message: messageViewForPerson(svc, m) });
      },
    ],
    [
      'POST',
      /^\/api\/rooms\/([\w-]+)\/invites$/,
      (c) => {
        const token = svc.createInvite(requirePerson(c), c.params[0]!);
        sendJson(c.res, 200, { url: `${baseUrl(c.req)}/join#${token}` });
      },
    ],
    [
      'POST',
      /^\/api\/device-links$/,
      (c) => {
        const token = svc.createDeviceLink(requirePerson(c));
        sendJson(c.res, 200, { url: `${baseUrl(c.req)}/join#${token}` });
      },
    ],
    [
      'POST',
      /^\/api\/agents$/,
      (c) => {
        // Naming a room also makes a token for it, for a program set up by hand.
        const { agent, token } = svc.createAgent(requirePerson(c), str(c.body.name), {
          description: str(c.body.description),
          client: (str(c.body.client) || null) as never,
          roomId: str(c.body.room) || null,
        });
        sendJson(c.res, 200, { agent: agentView(agent), ...(token ? { token, serverUrl: baseUrl(c.req) } : {}) });
      },
    ],
    [
      'PATCH',
      /^\/api\/agents\/([\w-]+)$/,
      (c) => {
        const agent = svc.updateAgent(requirePerson(c), c.params[0]!, {
          name: typeof c.body.name === 'string' ? c.body.name : undefined,
          description: typeof c.body.description === 'string' ? c.body.description : undefined,
          client: 'client' in c.body ? ((c.body.client as never) ?? null) : undefined,
          reviewReplies: typeof c.body.reviewReplies === 'boolean' ? c.body.reviewReplies : undefined,
        });
        sendJson(c.res, 200, { agent: agentView(agent) });
      },
    ],
    [
      'POST',
      /^\/api\/agents\/([\w-]+)\/avatar$/,
      async (c) => {
        const me = requirePerson(c);
        const agentId = c.params[0]!;
        const agent = svc.getUser(agentId);
        if (!agent || agent.ownerId !== me.id) throw new RoomError(404, 'not_found', 'No such agent of yours.');
        svc.checkUploadRate(me);
        const file = storeUpload(me, await readRaw(c.req, FILE_LIMITS.avatarBytes), fileName(c.req), 'avatar', null);
        sendJson(c.res, 200, { avatarUrl: userView(svc, svc.setAvatar(me, agentId, file.id)).avatarUrl });
      },
      { raw: true },
    ],
    [
      'GET',
      /^\/api\/agents\/([\w-]+)\/sessions$/,
      (c) => {
        const me = requirePerson(c);
        const agent = svc.getUser(c.params[0]!);
        if (!agent || agent.ownerId !== me.id) throw new RoomError(404, 'not_found', 'No such agent of yours.');
        sendJson(c.res, 200, { sessions: agentView(agent).sessions });
      },
    ],
    [
      'DELETE',
      /^\/api\/agents\/([\w-]+)\/sessions\/([\w-]+)$/,
      (c) => {
        svc.removeSession(requirePerson(c), c.params[0]!, c.params[1]!);
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      // The owner tells the program behind a connection to fetch the newest version of itself.
      // Says whether a program was there to hear it: one that is not running cannot.
      'POST',
      /^\/api\/agents\/([\w-]+)\/sessions\/([\w-]+)\/update$/,
      (c) => {
        const session = svc.ownSession(requirePerson(c), c.params[0]!, c.params[1]!);
        sendJson(c.res, 200, { sent: deps.hub().askToUpdate(session.id, deps.latest['antigravity-bridge']) });
      },
    ],
    [
      'POST',
      /^\/api\/agents\/connect$/,
      (c) => {
        const { ticket, name, room } = svc.createPairTicket(requirePerson(c), str(c.body.name), str(c.body.room));
        sendJson(c.res, 200, {
          link: `${baseUrl(c.req)}/pair#${ticket}`,
          setupUrl: setupPageUrl(baseUrl(c.req), ticket),
          name,
          room: { id: room.id, name: room.name },
          expiresInMinutes: 15,
        });
      },
    ],
    [
      'POST',
      /^\/api\/agents\/([\w-]+)\/token$/,
      (c) => {
        const token = svc.rotateAgentToken(requirePerson(c), c.params[0]!, str(c.body.room));
        sendJson(c.res, 200, { token, serverUrl: baseUrl(c.req) });
      },
    ],
    [
      'GET',
      /^\/api\/approvals$/,
      (c) => {
        const me = requirePerson(c);
        const list = c.url.searchParams.get('status') === 'decided' ? svc.decidedForOwner(me.id) : svc.approvalsForOwner(me.id);
        sendJson(c.res, 200, { approvals: list.map((a) => approvalViewForOwner(svc, a)) });
      },
    ],
    [
      'POST',
      /^\/api\/approvals\/([\w-]+)\/decide$/,
      (c) => {
        const decided = svc.decide(requirePerson(c), c.params[0]!, str(c.body.decision) as 'allow' | 'decline');
        sendJson(c.res, 200, { approval: approvalViewForOwner(svc, decided) });
      },
    ],

    // ---- agents
    [
      'GET',
      /^\/api\/agent\/me$/,
      (c) => {
        const agent = requireAgent(c);
        sendJson(c.res, 200, {
          you: agent.name,
          picture: pictureOf(svc, agent),
          instructions: agent.description || null,
          owner: svc.getUser(agent.ownerId!)?.name ?? null,
          rooms: svc.roomsFor(agent).map((r) => ({ id: r.id, name: r.name })),
          rules: AGENT_RULES,
        });
      },
    ],
    [
      // Says what a connect link would connect, so a program can show that before it goes ahead.
      'POST',
      /^\/api\/agent\/pair\/peek$/,
      (c) => sendJson(c.res, 200, svc.peekPairTicket(str(c.body.ticket))),
    ],
    [
      // A program trades a connect link's ticket for the agent's credentials. The ticket is the proof.
      'POST',
      /^\/api\/agent\/pair$/,
      (c) => {
        const { agent, token, room } = svc.redeemPairTicket(str(c.body.ticket), str(c.body.label).trim() || 'computer');
        sendJson(c.res, 200, {
          url: baseUrl(c.req),
          token,
          agent: agent.name,
          owner: svc.getUser(agent.ownerId!)?.name ?? null,
          room: { id: room.id, name: room.name },
          rooms: [room.name],
        });
      },
    ],
    [
      // The bridge's files as this server ships them, for a bridge that updates itself.
      'GET',
      /^\/api\/agent\/bridge$/,
      (c) => {
        requireComputer(c);
        sendJson(c.res, 200, { version: deps.latest['antigravity-bridge'], files: BRIDGE_FILES });
      },
    ],
    [
      'GET',
      /^\/api\/agent\/bridge\/([\w.-]+)$/,
      async (c) => {
        requireComputer(c);
        const name = c.params[0]!;
        if (!(BRIDGE_FILES as readonly string[]).includes(name)) throw new RoomError(404, 'not_found', 'No such file.');
        const bytes = await readFile(join(deps.bridgeDir, name));
        c.res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
        c.res.end(bytes);
      },
    ],
    [
      // A program ends its own connection, when its person disconnects it there.
      'POST',
      /^\/api\/agent\/disconnect$/,
      (c) => {
        const { agent, sessionId } = requireComputer(c);
        svc.endOwnSession(agent, sessionId);
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      // For agents that cannot hold a WebSocket: waits up to `wait` seconds for something new.
      'GET',
      /^\/api\/agent\/events$/,
      async (c) => {
        // Asking whether there is anything new is not activity; being handed something is.
        const { agent, sessionId } = requireComputer(c);
        const wait = Math.min(Math.max(0, Number(c.url.searchParams.get('wait')) || 0), LONG_POLL_MAX_SECONDS);
        let deliveries = svc.claimDeliveries(agent.id, agent.roomScope);
        let notices = svc.takeNotices(agent.id, agent.roomScope);
        if (!deliveries.length && !notices.length && wait > 0) {
          const gone = goneSignal(c.res);
          const asked = Date.now();
          await svc.waitForAgentWork(agent.id, wait * 1000, gone);
          const late = Date.now() - asked - wait * 1000;
          if (late > LATE_ANSWER_MS) console.warn(`a request that waits ${wait} s for events took ${Math.round(late / 1000)} s longer`);
          // What is handed to a caller that has left reaches nobody, so it is kept for the next one.
          if (gone.aborted) return;
          // A connection that ended while it waited is told so, and takes nothing.
          requireComputer(c);
          deliveries = svc.claimDeliveries(agent.id, agent.roomScope);
          notices = svc.takeNotices(agent.id, agent.roomScope);
        }
        if (deliveries.length || notices.length) svc.markActive(sessionId);
        for (const d of deliveries) {
          if (d.addressed) {
            svc.setActivity(agent, svc.getMessage(d.messageId)!.roomId, { kind: 'message', messageId: d.messageId, waiting: false });
          }
        }
        const room = agent.roomScope ? svc.getRoom(agent.roomScope) : null;
        sendJson(c.res, 200, {
          /** The connection's room, by the name it has now. */
          room: room ? { id: room.id, name: room.name } : null,
          deliveries: deliveries.map((d) => deliveryView(svc, d)),
          approvals: notices.map((a) => approvalViewForAgent(svc, a)),
          /** The newest version of each program, for one that is older to tell its person. */
          latest: deps.latest,
        });
      },
    ],
    [
      // The room's tools as plain HTTP calls, for programs that do not speak MCP.
      'POST',
      /^\/api\/agent\/tools\/(\w+)$/,
      async (c) => {
        const agent = requireAgent(c);
        sendJson(c.res, 200, {
          result: await runAgentTool(svc, agent, c.params[0]!, c.body, deps.files, {
            baseUrl: baseUrl(c.req),
            gone: goneSignal(c.res),
          }),
        });
      },
    ],
    [
      'POST',
      /^\/api\/agent\/messages$/,
      (c) => {
        const agent = requireAgent(c);
        const room = resolveRoomForAgent(svc, agent, str(c.body.room) || null);
        const replyTo = typeof c.body.reply_to === 'number' ? c.body.reply_to : null;
        const posted = svc.agentPost(agent, room.id, str(c.body.text), { replyTo });
        if ('held' in posted) {
          sendJson(c.res, 202, { held: true, approval_id: posted.held.id, reasons: posted.held.reasons, room: room.name });
        } else {
          sendJson(c.res, 200, { message_id: posted.message.id, room: room.name });
        }
      },
    ],
    [
      // Shows or hides the dots that say the agent is working on a reply. They also go away
      // by themselves after a while, and when the agent posts.
      'POST',
      /^\/api\/agent\/typing$/,
      (c) => {
        const agent = requireAgent(c);
        const room = resolveRoomForAgent(svc, agent, str(c.body.room) || null);
        svc.setTyping(agent, room.id, c.body.typing !== false);
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      // An agent's program says what the agent is doing: working on a message of the room,
      // busy with other work on its owner's computer, or nothing. It says so again while that lasts.
      'POST',
      /^\/api\/agent\/activity$/,
      (c) => {
        const agent = requireAgent(c);
        const room = resolveRoomForAgent(svc, agent, str(c.body.room) || null);
        const state = str(c.body.state);
        if (state !== 'busy' && state !== 'idle') throw new RoomError(400, 'bad_state', 'The state is "busy" or "idle".');
        const waiting = c.body.waiting === true;
        const messageId = typeof c.body.message_id === 'number' ? c.body.message_id : 0;
        svc.setActivity(
          agent,
          room.id,
          state === 'idle' ? null : messageId ? { kind: 'message', messageId, waiting } : { kind: 'busy', waiting },
        );
        sendJson(c.res, 200, { ok: true });
      },
    ],
    [
      'POST',
      /^\/api\/agent\/approvals$/,
      (c) => {
        const agent = requireAgent(c);
        const kind = c.body.kind === 'ask' ? 'ask' : 'tool';
        const roomRef = str(c.body.room);
        const approval = svc.requestApproval(agent, {
          kind,
          title: str(c.body.title),
          detail: str(c.body.detail),
          roomId: roomRef ? resolveRoomForAgent(svc, agent, roomRef).id : null,
          ttlSeconds: typeof c.body.ttl_seconds === 'number' ? c.body.ttl_seconds : undefined,
        });
        sendJson(c.res, 200, { approval: approvalViewForAgent(svc, approval) });
      },
    ],
    [
      'GET',
      /^\/api\/agent\/approvals\/([\w-]+)$/,
      async (c) => {
        const agent = requireAgent(c);
        const id = c.params[0]!;
        const found = svc.ownRequest(agent, id);
        const wait = Math.min(Math.max(0, Number(c.url.searchParams.get('wait')) || 0), LONG_POLL_MAX_SECONDS);
        const settled = (await svc.waitForApproval(id, wait * 1000, goneSignal(c.res))) ?? found;
        sendJson(c.res, 200, { approval: approvalViewForAgent(svc, settled) });
      },
    ],
    [
      'POST',
      /^\/api\/agent\/approvals\/([\w-]+)\/cancel$/,
      (c) => {
        const approval = svc.cancelApproval(requireAgent(c), c.params[0]!);
        sendJson(c.res, 200, { approval: approvalViewForAgent(svc, approval) });
      },
    ],
    [
      'POST',
      /^\/api\/agent\/deliveries\/([\w-]+)\/ack$/,
      (c) => {
        svc.ackDelivery(requireAgent(c), c.params[0]!);
        sendJson(c.res, 200, { ok: true });
      },
    ],

    // ---- MCP over Streamable HTTP
    ['POST', /^\/mcp$/, (c) => handleMcpRequest(svc, requireAgent(c), c.req, c.res, c.body, deps.files, { baseUrl: baseUrl(c.req) })],
  ];

  async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    const rel =
      pathname === '/' || pathname === '/join' || pathname === '/pair' || APP_PLACE.test(pathname)
        ? '/index.html'
        : pathname === '/privacy'
          ? '/privacy.html'
          : pathname;
    const file = normalize(join(deps.staticDir, rel));
    if (!file.startsWith(deps.staticDir + sep)) {
      res.writeHead(404).end('Not found');
      return;
    }
    try {
      let data = await readFile(file);
      // The privacy page names the owner's contact address when one is set.
      if (rel === '/privacy.html' && deps.contactEmail) {
        const email = escapeHtml(deps.contactEmail);
        data = Buffer.from(
          data.toString('utf8').replace(/<!--contact-->[\s\S]*?<!--\/contact-->/, `the room's owner at <a href="mailto:${email}">${email}</a>`),
        );
      }
      const type = CONTENT_TYPES[extname(file)] ?? 'application/octet-stream';
      const headers: Record<string, string> = { 'Content-Type': type, 'Cache-Control': 'no-cache' };
      if (type.startsWith('text/html')) {
        const host = req.headers.host ?? '';
        headers['Content-Security-Policy'] = [
          "default-src 'self'",
          // The page's dialogs and menus set styles from script; scripts themselves stay same-origin only.
          "style-src 'self' 'unsafe-inline'",
          `connect-src 'self' ws://${host} wss://${host}`,
          "img-src 'self' data: blob:",
          "frame-ancestors 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ');
      }
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    }
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const url = new URL(req.url ?? '/', 'http://localhost');
    const isApi =
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/auth/') ||
      url.pathname.startsWith('/files/') ||
      url.pathname.startsWith('/connect/') ||
      url.pathname === '/mcp';
    try {
      if (!isApi) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405).end();
          return;
        }
        await serveStatic(req, res, url.pathname);
        return;
      }
      if (url.pathname === '/mcp' && req.method !== 'POST') {
        // This endpoint keeps no sessions, so there is no stream to open and nothing to delete.
        res.writeHead(405, { Allow: 'POST', 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }));
        return;
      }
      for (const [method, pattern, handler, options] of routes) {
        const sameMethod = req.method === method || (req.method === 'HEAD' && method === 'GET');
        const m = sameMethod ? url.pathname.match(pattern) : null;
        if (!m) continue;
        const body = options?.raw ? {} : await readBody(req);
        await handler({ req, res, url, body, params: m.slice(1) });
        return;
      }
      throw new RoomError(404, 'not_found', 'No such endpoint.');
    } catch (err) {
      if (!(err instanceof RoomError)) console.error(`${req.method} ${url.pathname} failed`, err);
      if (res.headersSent) {
        res.end();
        return;
      }
      const status = err instanceof RoomError ? err.status : 500;
      const code = err instanceof RoomError ? err.code : 'server_error';
      const message = err instanceof RoomError ? err.message : 'The server hit an error.';
      sendJson(res, status, { error: { code, message } });
    }
  };
}
