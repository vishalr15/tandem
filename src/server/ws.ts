import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Delivery, RoomService, ServerEvent, User } from './core.js';
import { cleanVersion, isProgram } from './versions.js';
import { activityView, approvalViewForAgent, approvalViewForOwner, deliveryView, messageViewForPerson, userView } from './views.js';

interface Conn {
  ws: WebSocket;
  user: User | null;
  /** For an agent: which of its connections this socket belongs to, and the room that connection is for. */
  sessionId: string | null;
  roomId: string | null;
  alive: boolean;
}

const AUTH_TIMEOUT_MS = 5000;
const HEARTBEAT_MS = 30_000;
const POLL_PRESENCE_MS = 45_000;
const POLL_SWEEP_MS = 10_000;

/**
 * Live connections. A browser is signed in by its session cookie during the handshake.
 * An agent connects without one and must send {"type":"auth","token":"..."} first.
 * The socket only pushes: every change goes through the HTTP API.
 */
export class Hub {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  private readonly conns = new Set<Conn>();
  private readonly stopListening: () => void;
  private readonly heartbeat: NodeJS.Timeout;
  private readonly pollSweep: NodeJS.Timeout;
  /** Connections that fetch their messages over HTTP, by connection id: when each last asked. */
  private readonly pollers = new Map<string, { at: number; agentId: string; roomId: string }>();
  private closed = false;

  constructor(
    private readonly svc: RoomService,
    private readonly personFromRequest: (req: IncomingMessage) => User | null,
    private readonly sameOrigin: (req: IncomingMessage) => boolean,
  ) {
    this.stopListening = svc.on((e) => this.route(e));
    this.heartbeat = setInterval(() => this.checkAlive(), HEARTBEAT_MS);
    this.heartbeat.unref();
    this.pollSweep = setInterval(() => this.forgetQuietPollers(), POLL_SWEEP_MS);
    this.pollSweep.unref();
  }

  /** Counts a connection that asks for its messages over HTTP as online for a while. */
  touch(agent: User, sessionId: string, roomId: string): void {
    const wasOnline = this.isSessionOnline(sessionId);
    this.pollers.set(sessionId, { at: Date.now(), agentId: agent.id, roomId });
    if (!wasOnline) this.announceAgent(agent.id, roomId, sessionId, true);
  }

  /**
   * Tells the program behind a connection to fetch the newest version of itself, and says
   * whether one was listening. Only a program that holds a socket can be told.
   */
  askToUpdate(sessionId: string, version: string | null): boolean {
    let isTold = false;
    for (const c of this.conns) {
      if (c.sessionId !== sessionId) continue;
      this.send(c, { type: 'update', version });
      isTold = true;
    }
    return isTold;
  }

  /** True while one of an agent's connections holds a socket or has asked lately. */
  isSessionOnline(sessionId: string): boolean {
    for (const c of this.conns) if (c.sessionId === sessionId) return true;
    return Date.now() - (this.pollers.get(sessionId)?.at ?? 0) < POLL_PRESENCE_MS;
  }

  /** True while the agent's connection to this room is live. */
  isAgentOnlineIn(agentId: string, roomId: string): boolean {
    for (const c of this.conns) if (c.user?.id === agentId && c.roomId === roomId) return true;
    for (const p of this.pollers.values()) {
      if (p.agentId === agentId && p.roomId === roomId && Date.now() - p.at < POLL_PRESENCE_MS) return true;
    }
    return false;
  }

  private forgetQuietPollers(): void {
    for (const [sessionId, p] of this.pollers) {
      if (Date.now() - p.at < POLL_PRESENCE_MS) continue;
      this.pollers.delete(sessionId);
      if (!this.isSessionOnline(sessionId)) this.announceAgent(p.agentId, p.roomId, sessionId, false);
    }
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const person = this.personFromRequest(req);
    // A page on another site must not be able to open a socket that rides on the cookie.
    if (person && !this.sameOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws, person));
  }

  private accept(ws: WebSocket, person: User | null): void {
    const conn: Conn = { ws, user: null, sessionId: null, roomId: null, alive: true };
    this.conns.add(conn);
    ws.on('pong', () => (conn.alive = true));
    ws.on('error', () => ws.terminate());

    let authTimer: NodeJS.Timeout | null = null;
    if (person) {
      this.signIn(conn, person);
    } else {
      authTimer = setTimeout(() => ws.close(4401, 'no auth message'), AUTH_TIMEOUT_MS);
    }

    ws.on('message', (data) => {
      let msg: { type?: unknown; token?: unknown; program?: unknown; version?: unknown };
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!conn.user) {
        const found = msg?.type === 'auth' && typeof msg.token === 'string' ? this.svc.agentForToken(msg.token) : null;
        if (!found) {
          ws.close(4401, 'bad token');
          return;
        }
        if (authTimer) clearTimeout(authTimer);
        const wasOnline = this.isSessionOnline(found.sessionId);
        conn.sessionId = found.sessionId;
        conn.roomId = found.roomId;
        this.svc.touchSession(found.sessionId);
        // A program says which it is and its version as it signs in.
        const version = cleanVersion(msg.version);
        if (isProgram(msg.program) && version) this.svc.noteProgram(found.sessionId, msg.program, version);
        this.signInAgent(conn, found.agent, wasOnline);
        return;
      }
      if (msg?.type === 'ping') {
        if (conn.sessionId) this.svc.touchSession(conn.sessionId);
        this.send(conn, { type: 'pong' });
      }
    });

    ws.on('close', () => {
      if (authTimer) clearTimeout(authTimer);
      this.conns.delete(conn);
      if (this.closed || !conn.user) return;
      if (conn.user.kind === 'agent') {
        if (conn.sessionId && conn.roomId && !this.isSessionOnline(conn.sessionId)) {
          this.announceAgent(conn.user.id, conn.roomId, conn.sessionId, false);
        }
      } else if (!this.isOnline(conn.user.id)) {
        this.announcePresence(conn.user, false);
      }
    });
  }

  private signIn(conn: Conn, person: User): void {
    const wasOnline = this.isOnline(person.id);
    conn.user = person;
    this.send(conn, { type: 'hello', user: userView(this.svc, person) });
    if (!wasOnline) this.announcePresence(person, true);
  }

  /** An agent's connection is live: it gets what waits for it in its room. */
  private signInAgent(conn: Conn, agent: User, wasOnline: boolean): void {
    const room = this.svc.getRoom(conn.roomId!);
    conn.user = agent;
    this.send(conn, { type: 'hello', user: userView(this.svc, agent), room: room ? { id: room.id, name: room.name } : null });
    for (const d of this.svc.pendingDeliveries(agent.id, conn.roomId!)) this.deliver(agent, d);
    if (!wasOnline) this.announceAgent(agent.id, conn.roomId!, conn.sessionId!, true);
  }

  /** The agent's sockets for one room. */
  private socketsIn(agentId: string, roomId: string): Conn[] {
    return [...this.conns].filter((c) => c.user?.id === agentId && c.roomId === roomId);
  }

  /**
   * Hands a released message to the agent's sockets for the message's room, and says whether
   * there was one. A message that names the agent puts up its dots.
   */
  private deliver(agent: User, d: Delivery): boolean {
    const roomId = this.svc.getMessage(d.messageId)!.roomId;
    const sockets = this.socketsIn(agent.id, roomId);
    if (!sockets.length) return false;
    const payload = { type: 'deliver', delivery: deliveryView(this.svc, d) };
    for (const c of sockets) {
      this.send(c, payload);
      if (c.sessionId) this.svc.markActive(c.sessionId);
    }
    if (d.addressed) this.svc.setActivity(agent, roomId, { kind: 'message', messageId: d.messageId, waiting: false });
    return true;
  }

  /** True while a person has a page open, or an agent has a live connection to any room. */
  isOnline(userId: string): boolean {
    for (const c of this.conns) if (c.user?.id === userId) return true;
    for (const p of this.pollers.values()) if (p.agentId === userId && Date.now() - p.at < POLL_PRESENCE_MS) return true;
    return false;
  }

  private send(conn: Conn, payload: unknown): void {
    if (conn.ws.readyState === conn.ws.OPEN) conn.ws.send(JSON.stringify(payload));
  }

  private sendToUser(userId: string, payload: unknown): void {
    for (const c of this.conns) if (c.user?.id === userId) this.send(c, payload);
  }

  private sendToPeopleIn(roomId: string, payload: unknown): void {
    for (const c of this.conns) {
      if (c.user?.kind === 'person' && this.svc.canAccessRoom(c.user, roomId)) this.send(c, payload);
    }
  }

  /** Tells the people in a room that an agent's connection to it came or went. */
  private announceAgent(agentId: string, roomId: string, sessionId: string, online: boolean): void {
    this.sendToPeopleIn(roomId, { type: 'presence', userId: agentId, online, roomId, sessionId });
    // A program that is gone is not working on anything: what it said it was doing comes down with it.
    const agent = online ? null : this.svc.getUser(agentId);
    if (agent) this.svc.setActivity(agent, roomId, null);
  }

  private announcePresence(user: User, online: boolean): void {
    const rooms = new Set(this.svc.roomsFor(user).map((r) => r.id));
    for (const c of this.conns) {
      if (c.user?.kind !== 'person') continue;
      if (this.svc.roomsFor(c.user).some((r) => rooms.has(r.id))) {
        this.send(c, { type: 'presence', userId: user.id, online });
      }
    }
  }

  private route(e: ServerEvent): void {
    switch (e.type) {
      case 'message':
        this.sendToPeopleIn(e.message.roomId, { type: 'message', message: messageViewForPerson(this.svc, e.message) });
        break;
      case 'relay':
        this.sendToPeopleIn(e.roomId, {
          type: 'relay',
          messageId: e.messageId,
          agentId: e.agentId,
          status: e.status,
        });
        break;
      case 'approval':
        this.sendToUser(e.approval.ownerId, { type: 'approval', approval: approvalViewForOwner(this.svc, e.approval) });
        if (e.approval.kind !== 'relay' && e.approval.status !== 'pending') {
          const payload = {
            type: 'approval',
            approval: approvalViewForAgent(this.svc, e.approval),
            answered_inline: e.answeredInline,
          };
          // The answer goes to the connection of the room it was asked in.
          for (const c of this.conns) {
            if (c.user?.id === e.approval.agentId && (!e.approval.roomId || c.roomId === e.approval.roomId)) this.send(c, payload);
          }
        }
        break;
      case 'delivery': {
        const agent = this.svc.getUser(e.delivery.agentId);
        if (agent) this.deliver(agent, e.delivery);
        break;
      }
      case 'session-removed': {
        // A connection its owner ended, that another took over, or that was idle too long is cut at once.
        const wasOnline = this.isSessionOnline(e.sessionId);
        for (const c of this.conns) {
          if (c.sessionId !== e.sessionId) continue;
          c.sessionId = null;
          c.ws.close(4401, 'disconnected');
        }
        this.pollers.delete(e.sessionId);
        if (wasOnline) this.announceAgent(e.agentId, e.roomId, e.sessionId, false);
        break;
      }
      case 'typing':
        this.sendToPeopleIn(e.roomId, { type: 'typing', roomId: e.roomId, agentId: e.agentId, typing: e.typing });
        break;
      case 'activity':
        this.sendToPeopleIn(e.roomId, {
          type: 'activity',
          roomId: e.roomId,
          agentId: e.agentId,
          activity: e.activity ? activityView(this.svc, e.activity) : null,
        });
        break;
      case 'members':
        for (const c of this.conns) if (c.user?.kind === 'person') this.send(c, { type: 'members' });
        break;
    }
  }

  private checkAlive(): void {
    for (const c of this.conns) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }

  close(): void {
    this.closed = true;
    clearInterval(this.heartbeat);
    clearInterval(this.pollSweep);
    this.stopListening();
    for (const c of this.conns) c.ws.terminate();
    this.wss.close();
  }
}
