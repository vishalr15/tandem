import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { AGENT_IDLE_HOURS, RoomService } from './core.js';
import { openDb } from './db.js';
import { FileStore } from './files.js';
import { cookieValue, createRequestHandler, sameOrigin, SESSION_COOKIE } from './http.js';
import { OAuth, type OAuthConfig } from './oauth.js';
import { readLatest } from './versions.js';
import { Hub } from './ws.js';

export interface AppOptions {
  /** Path of the SQLite file, or ":memory:". */
  dbPath: string;
  /** The address people and agents use to reach the server. Invite links are built from it. */
  publicUrl?: string | null;
  /** Credentials for sign-in with Google and GitHub. A provider left out is switched off. */
  oauth?: OAuthConfig;
  /**
   * Email addresses allowed to make a new account by signing in with a provider. Empty or left
   * out, any account may. Accounts already linked to someone, and invite links, always work.
   */
  signInEmails?: string[];
  /** Folder of the built web page. Defaults to web/dist next to the server's code. */
  staticDir?: string;
  /** Folder for uploaded files. Defaults to "files" next to the database, or a temporary folder for ":memory:". */
  filesDir?: string;
  /** Folder of the Antigravity bridge's files. Defaults to integrations/antigravity next to the server's code. */
  bridgeDir?: string;
  /** The address the privacy page gives for questions about people's data. Left out, it says to ask the room's owner. */
  contactEmail?: string | null;
  /**
   * Hours without activity before an agent's computer is disconnected. Defaults to
   * AGENT_IDLE_HOURS; 0 keeps computers connected until their owner unlinks them.
   */
  agentIdleHours?: number;
  /**
   * Where people install the Claude plugin from, for the page to show them: a GitHub repository
   * as owner/name, or an https address. Left out, the page describes the step without naming one.
   */
  pluginMarketplace?: string | null;
}

/** Where `npm run build` puts the web page. */
export const WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));

/** The Antigravity bridge's files, which the room hands to setup scripts. */
export const BRIDGE_DIR = fileURLToPath(new URL('../../integrations/antigravity', import.meta.url));

export interface App {
  server: Server;
  svc: RoomService;
  hub: Hub;
  /** Starts listening and resolves with the port in use. Port 0 picks a free one. */
  listen(port: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

const SWEEP_MS = 2000;

export function createApp(opts: AppOptions): App {
  const db = openDb(opts.dbPath);
  const svc = new RoomService(db);
  const files = new FileStore(
    opts.filesDir ??
      (opts.dbPath === ':memory:' ? mkdtempSync(join(tmpdir(), 'tandem-files-')) : join(dirname(opts.dbPath), 'files')),
  );
  const hub: Hub = new Hub(svc, (req) => svc.userForSession(cookieValue(req, SESSION_COOKIE)), sameOrigin);

  const agentIdleHours = opts.agentIdleHours ?? AGENT_IDLE_HOURS;

  const handle = createRequestHandler({
    svc,
    hub: () => hub,
    oauth: new OAuth(opts.oauth),
    signInEmails: opts.signInEmails ?? [],
    files,
    publicUrl: opts.publicUrl?.replace(/\/+$/, '') || null,
    staticDir: opts.staticDir ?? WEB_DIR,
    bridgeDir: opts.bridgeDir ?? BRIDGE_DIR,
    latest: readLatest(opts.bridgeDir ?? BRIDGE_DIR),
    contactEmail: opts.contactEmail ?? null,
    agentIdleHours,
    pluginMarketplace: opts.pluginMarketplace ?? null,
  });

  const server = createServer((req, res) => void handle(req, res));
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://localhost').pathname === '/ws') {
      hub.handleUpgrade(req, socket, head);
    } else {
      socket.destroy();
    }
  });

  const sweeper = setInterval(() => {
    svc.sweepExpired();
    if (agentIdleHours > 0) svc.sweepIdleAgents(agentIdleHours * 60 * 60 * 1000);
    for (const id of svc.sweepUnsentFiles()) files.remove(id);
  }, SWEEP_MS);
  sweeper.unref();

  return {
    server,
    svc,
    hub,
    listen(port, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => resolve((server.address() as AddressInfo).port));
      });
    },
    close() {
      clearInterval(sweeper);
      hub.close();
      return new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
        server.closeAllConnections();
      });
    },
  };
}
