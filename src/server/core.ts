import { createHash, randomBytes } from 'node:crypto';
import type { Db } from './db.js';
import { looksPrivate } from './privacy.js';
import { namedWithoutTag, tagVocatives } from './tagging.js';

/**
 * The room's rules live in this file.
 *
 * - An agent is tied to one owner, the person who created it.
 * - What an agent's owner writes reaches the agent at once: a message that @mentions
 *   the agent, and also a message that mentions nobody, which is open to the owner's agents.
 * - A mention written by anyone else (another person or another agent) is held
 *   behind an approval that only the agent's owner can decide.
 * - Everything else in the room wakes no agent. An agent gets it as background with its
 *   next message, so it knows the conversation without anyone but its owner setting it off.
 * - Only the owner of an agent can decide any approval that concerns it.
 * - The owner can set auto mode for a room: there each request of their agent is allowed as it
 *   is made, and nobody is asked.
 * - The room says so in a line of its own when a request is approved, and by whom.
 */

export type UserKind = 'person' | 'agent';
export type ApprovalKind = 'relay' | 'ask' | 'tool' | 'post';
export type Client = 'claude' | 'antigravity' | 'other';
export type RoomKind = 'room' | 'direct';
export type ApprovalStatus = 'pending' | 'allowed' | 'declined' | 'expired';
export type DeliveryStatus = 'held' | 'ready' | 'delivered' | 'declined' | 'expired';
export type Decision = 'allow' | 'decline';
/** How an agent's requests in a room are answered: by its owner each time, or allowed as they are made. */
export type ApprovalMode = 'ask' | 'auto';

/** How an agent should weigh a message, as computed by the server. */
export type Authority = 'owner' | 'request' | 'approved' | 'held' | 'declined' | 'context' | 'self' | 'system';

export interface User {
  id: string;
  kind: UserKind;
  name: string;
  ownerId: string | null;
  createdAt: number;
  avatarFileId: string | null;
  /** A person's own words about themself; for an agent, its owner's instructions for it. */
  description: string;
  /** What runs an agent, as its owner said. */
  client: Client | null;
  /** For an agent: every reply waits for its owner's OK. */
  reviewReplies: boolean;
  onboardedAt: number | null;
  /**
   * On an agent as one of its connections acts for it: the one room that connection is for.
   * The agent as the server itself looks it up has none, and stands for every room of its owner.
   */
  roomScope?: string;
}

export interface Room {
  id: string;
  name: string;
  createdAt: number;
  kind: RoomKind;
  description: string;
}

export interface FileRecord {
  id: string;
  uploaderId: string;
  purpose: 'message' | 'avatar';
  roomId: string | null;
  messageId: number | null;
  name: string;
  mime: string;
  kind: 'image' | 'document';
  size: number;
  sha256: string;
  createdAt: number;
}

/** One connection of an agent: a program that speaks as it in one room. */
export interface AgentSession {
  id: string;
  agentId: string;
  roomId: string;
  label: string;
  createdAt: number;
  lastSeenAt: number | null;
  /** The program that speaks through it and that program's version, as the program says. Null until it has. */
  program: string | null;
  programVersion: string | null;
}

/** One room as a person's sidebar shows it. */
export interface RoomStats {
  unread: number;
  /** Unread messages that name the person, one of their agents, or everyone. */
  mentions: number;
  muted: boolean;
  archived: boolean;
  /** How the requests of the person's agent are answered in the room. */
  approvalMode: ApprovalMode;
  last: Message | null;
  people: number;
  agents: number;
  /** In a direct conversation, the other person. */
  directWith: User | null;
}

export interface Message {
  id: number;
  roomId: string;
  senderId: string | null;
  text: string;
  createdAt: number;
  /** The message this one answers, if it says so. */
  replyTo: number | null;
}

export interface Approval {
  id: string;
  kind: ApprovalKind;
  agentId: string;
  ownerId: string;
  roomId: string | null;
  requesterId: string | null;
  messageId: number | null;
  title: string;
  detail: string;
  status: ApprovalStatus;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
  /** For a held reply: what in it looks private. */
  reasons: string[];
  /** For a held reply: what to post once allowed. For a room change an agent asked for: the change. */
  payload: { text: string; replyTo: number | null; files: string[] } | { action: AgentAction } | null;
  /** True when auto mode allowed it and its owner was not asked. */
  auto: boolean;
}

/** A change to rooms that an agent makes for its owner. People are named by id. */
export type AgentAction =
  | { type: 'create_room'; name: string; description: string; people: string[] }
  | { type: 'add_people'; roomId: string; people: string[] };

/** What came of an agent's room change. */
export interface ActionResult {
  done: boolean;
  /** The room that was made or added to. */
  room: { id: string; name: string } | null;
  /** The people who are in the room because of it, by name. */
  added: string[];
  /** Those named who were in the room already. */
  alreadyThere: string[];
  /** Why it was not done, when it was not. */
  problem: string | null;
}

/**
 * What an agent is doing, as its room shows it: working on a message of the room, or busy
 * with other work on its owner's computer. `waiting` is true while its program waits for
 * its owner there, as at a permission prompt.
 */
export type Activity = { kind: 'message'; messageId: number; waiting: boolean } | { kind: 'busy'; waiting: boolean };

export interface Delivery {
  id: string;
  messageId: number;
  agentId: string;
  status: DeliveryStatus;
  /**
   * "owner": the agent's owner wrote it. "request": someone else addressed the agent, and it was
   * handed over at once. "approved": someone else addressed it and the owner clicked Allow.
   */
  authority: 'owner' | 'request' | 'approved';
  approvalId: string | null;
  createdAt: number;
  /** False for a message its sender addressed to nobody, which the owner's agents may leave unanswered. */
  addressed: boolean;
}

export type ServerEvent =
  | { type: 'message'; message: Message }
  | { type: 'relay'; roomId: string; messageId: number; agentId: string; status: DeliveryStatus }
  | { type: 'approval'; approval: Approval; answeredInline: boolean }
  | { type: 'delivery'; delivery: Delivery }
  | { type: 'members'; userId: string }
  | { type: 'typing'; roomId: string; agentId: string; typing: boolean }
  | { type: 'activity'; roomId: string; agentId: string; activity: Activity | null }
  | { type: 'session-removed'; agentId: string; sessionId: string; roomId: string };

export class RoomError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const LIMITS = {
  messageChars: 8000,
  titleChars: 200,
  detailChars: 4000,
  roomNameChars: 60,
  agentsPerPerson: 1,
  pendingApprovalsPerAgent: 20,
  personPostsPerMinute: 60,
  agentPostsPerMinute: 20,
  historyPage: 50,
  historyPageMax: 200,
  backgroundMessages: 20,
  descriptionChars: 500,
  instructionsChars: 2000,
  uploadsPerMinute: 30,
};

const DAY = 24 * 60 * 60 * 1000;
const INVITE_TTL = 7 * DAY;
const MESSAGE_APPROVAL_TTL = DAY;
const TOOL_APPROVAL_TTL_DEFAULT = 120;
const TOOL_APPROVAL_TTL_MAX = 15 * 60;
const PAIR_TICKET_TTL = 15 * 60 * 1000;
const DELIVERY_LEASE = 60 * 1000;
const NOTICES_KEPT = 20;
/** How long a room shows what an agent is doing without the agent's program saying so again. */
const ACTIVITY_TTL = 90 * 1000;
/** How long a reply that was sent back for naming a member without a tag is let through when sent again. */
const TAG_CHECK_TTL = 10 * 60 * 1000;
/** How long the same room change asked for again counts as the one already made. */
const ACTION_REPEAT_TTL = 10 * 60 * 1000;
/** How long the outcome of an agent's room change is kept for the agent to ask for. */
const ACTION_RESULT_TTL = 30 * 60 * 1000;
/** How long an unaddressed message waits for an agent that is not connected before it becomes background. */
const OPEN_MESSAGE_TTL = 10 * 60 * 1000;
/**
 * Agent messages in a row, with no person writing in between, after which a mention from one
 * agent to another waits for the mentioned agent's owner again, so two agents cannot keep
 * each other going.
 */
export const AGENT_RUN_LIMIT = 6;
/** The same limit for an agent whose owner has auto mode on: longer, since they chose to let it run, but not endless. */
export const AUTO_AGENT_RUN_LIMIT = 30;
/** How long the line about an agent's approved tool calls goes on counting further ones. */
const TOOL_LINE_TTL = 10 * 60 * 1000;
/** How long after an agent's message an untagged message from whom it spoke to counts as following it. */
const FOLLOW_UP_TTL = 10 * 60 * 1000;
/** How long a reply held for its owner's OK waits before it is dropped. */
const POST_APPROVAL_TTL = 10 * 60 * 1000;
/** How long a file uploaded for a message that was never sent is kept. */
const UNSENT_FILE_TTL = DAY;
/** How often a session's last-seen time is written down. */
const SEEN_WRITE_EVERY = 30 * 1000;
/** Hours without anything passing between a room and the program connected to it before that connection is ended. */
export const AGENT_IDLE_HOURS = 6;

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/;
const MENTION_PATTERN = /(?:^|[^A-Za-z0-9_@-])@([A-Za-z0-9][A-Za-z0-9_-]{1,29})/g;
const EVERYONE = 'everyone';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newToken(prefix: string): string {
  return `${prefix}_${randomBytes(32).toString('base64url')}`;
}

function newId(): string {
  return randomBytes(9).toString('base64url');
}

type Row = Record<string, unknown>;

function toUser(r: Row): User {
  return {
    id: r.id as string,
    kind: r.kind as UserKind,
    name: r.name as string,
    ownerId: (r.owner_id as string | null) ?? null,
    createdAt: r.created_at as number,
    avatarFileId: (r.avatar_file_id as string | null) ?? null,
    description: (r.description as string | null) ?? '',
    client: (r.client as Client | null) ?? null,
    reviewReplies: r.review_replies === 1,
    onboardedAt: (r.onboarded_at as number | null) ?? null,
  };
}

function toRoom(r: Row): Room {
  return {
    id: r.id as string,
    name: r.name as string,
    createdAt: r.created_at as number,
    kind: ((r.kind as RoomKind | null) ?? 'room') as RoomKind,
    description: (r.description as string | null) ?? '',
  };
}

function toFile(r: Row): FileRecord {
  return {
    id: r.id as string,
    uploaderId: r.uploader_id as string,
    purpose: r.purpose as FileRecord['purpose'],
    roomId: (r.room_id as string | null) ?? null,
    messageId: (r.message_id as number | null) ?? null,
    name: r.name as string,
    mime: r.mime as string,
    kind: r.kind as FileRecord['kind'],
    size: r.size as number,
    sha256: r.sha256 as string,
    createdAt: r.created_at as number,
  };
}

function toSession(r: Row): AgentSession {
  return {
    id: r.id as string,
    agentId: r.agent_id as string,
    roomId: r.room_id as string,
    label: r.label as string,
    createdAt: r.created_at as number,
    lastSeenAt: (r.last_seen_at as number | null) ?? null,
    program: (r.program as string | null) ?? null,
    programVersion: (r.program_version as string | null) ?? null,
  };
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toMessage(r: Row): Message {
  return {
    id: r.id as number,
    roomId: r.room_id as string,
    senderId: (r.sender_id as string | null) ?? null,
    text: r.text as string,
    createdAt: r.created_at as number,
    replyTo: (r.reply_to as number | null) ?? null,
  };
}

function toApproval(r: Row): Approval {
  return {
    id: r.id as string,
    kind: r.kind as ApprovalKind,
    agentId: r.agent_id as string,
    ownerId: r.owner_id as string,
    roomId: (r.room_id as string | null) ?? null,
    requesterId: (r.requester_id as string | null) ?? null,
    messageId: (r.message_id as number | null) ?? null,
    title: r.title as string,
    detail: r.detail as string,
    status: r.status as ApprovalStatus,
    createdAt: r.created_at as number,
    expiresAt: r.expires_at as number,
    decidedAt: (r.decided_at as number | null) ?? null,
    reasons: parseJson<string[]>(r.reasons, []),
    payload: parseJson<Approval['payload']>(r.payload, null),
    auto: r.auto === 1,
  };
}

function toDelivery(r: Row): Delivery {
  return {
    id: r.id as string,
    messageId: r.message_id as number,
    agentId: r.agent_id as string,
    status: r.status as DeliveryStatus,
    authority: r.authority as Delivery['authority'],
    approvalId: (r.approval_id as string | null) ?? null,
    createdAt: r.created_at as number,
    addressed: r.addressed !== 0,
  };
}

/** An account at a sign-in provider, as that provider identifies it. */
export interface Identity {
  provider: string;
  /** The provider's own stable id for the account. */
  subject: string;
  /** What to show the person for it, such as an email address or a user name. */
  label: string;
  /** A member name the provider's profile suggests, used when the person typed none. */
  suggestedName?: string;
  /** The account's email address, when the provider says it is verified. */
  email?: string;
}

export interface InvitePeek {
  kind: 'setup' | 'person' | 'device';
  roomName: string | null;
  userName: string | null;
}

export interface AgentMessageView {
  id: number;
  room: string;
  sender: { name: string; kind: UserKind | 'system'; owner: string | null };
  authority: Authority;
  addressed_to_you: boolean;
  text: string | null;
  withheld: boolean;
  /** The id of the message this one answers, if it says so. */
  reply_to: number | null;
  /** Files attached to it; none while its text is withheld. */
  attachments: AgentFileView[];
  created_at: string;
}

export interface AgentFileView {
  id: string;
  name: string;
  mime: string;
  kind: 'image' | 'document';
  size: number;
}

export interface RelayView {
  agentId: string;
  status: DeliveryStatus;
  addressed: boolean;
  /** True when the agent's owner clicked Allow before it was handed over. */
  approved: boolean;
}

/** The outcome of a room change that was not made. */
function notDone(problem: string): ActionResult {
  return { done: false, room: null, added: [], alreadyThere: [], problem };
}

export class RoomService {
  private listeners = new Set<(e: ServerEvent) => void>();
  private waiters = new Map<string, Set<(a: Approval) => void>>();
  private postTimes = new Map<string, number[]>();
  /** Until when each released message is held for the program that took it. */
  private leases = new Map<string, number>();
  /** Answers to ask_owner requests that the asking call did not get to hear, per agent. */
  private notices = new Map<string, Approval[]>();
  private workWaiters = new Map<string, Set<() => void>>();
  /** What each agent is doing in a room and until when the room shows it, by "agentId roomId". */
  private activity = new Map<string, { until: number; activity: Activity }>();
  /** The reply each agent was last sent back for naming a member without a tag, by "agentId roomId". */
  private tagChecks = new Map<string, { text: string; at: number }>();
  /** The room's newest line about an agent's approved tool calls, by agent id and room id, while it still counts them. */
  private toolLines = new Map<string, { messageId: number; by: string; tools: string[]; count: number; at: number }>();
  /** What came of each room change an agent asked for, by approval id, and of its last one, by agent id. */
  private actionResults = new Map<string, { result: ActionResult; at: number; key: string }>();

  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  on(listener: (e: ServerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(e: ServerEvent): void {
    if (e.type === 'delivery') this.wake(e.delivery.agentId);
    for (const l of this.listeners) {
      try {
        l(e);
      } catch (err) {
        console.error('event listener failed', err);
      }
    }
  }

  // ---------------------------------------------------------------- people, agents, rooms

  getUser(id: string): User | null {
    const r = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Row | undefined;
    return r ? toUser(r) : null;
  }

  private requireUser(id: string): User {
    const u = this.getUser(id);
    if (!u) throw new RoomError(404, 'not_found', 'No such member.');
    return u;
  }

  private insertUser(kind: UserKind, name: string, ownerId: string | null, tokenHash: string | null): User {
    const clean = name.trim();
    if (!NAME_PATTERN.test(clean)) {
      throw new RoomError(
        400,
        'bad_name',
        'Names are 2 to 30 characters: letters, digits, "-" and "_", starting with a letter or digit.',
      );
    }
    const taken = this.db.prepare('SELECT 1 FROM users WHERE name_key = ?').get(clean.toLowerCase());
    if (taken) throw new RoomError(409, 'name_taken', `The name "${clean}" is already in use.`);
    const id = newId();
    this.db
      .prepare(
        'INSERT INTO users (id, kind, name, name_key, owner_id, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, kind, clean, clean.toLowerCase(), ownerId, tokenHash, this.now());
    return this.requireUser(id);
  }

  getRoom(id: string): Room | null {
    const r = this.db.prepare('SELECT * FROM rooms WHERE id = ?').get(id) as Row | undefined;
    return r ? toRoom(r) : null;
  }

  private checkRoomName(name: string): string {
    const clean = String(name ?? '').trim();
    if (!clean || clean.length > LIMITS.roomNameChars) {
      throw new RoomError(400, 'bad_room_name', `Room names are 1 to ${LIMITS.roomNameChars} characters.`);
    }
    return clean;
  }

  private checkDescription(text: string): string {
    const clean = String(text ?? '').trim();
    if (clean.length > LIMITS.descriptionChars) {
      throw new RoomError(400, 'too_long', `Descriptions are at most ${LIMITS.descriptionChars} characters.`);
    }
    return clean;
  }

  /** An owner's instructions for their agent, which the agent gets with every message. */
  private checkInstructions(text: string): string {
    const clean = String(text ?? '').trim();
    if (clean.length > LIMITS.instructionsChars) {
      throw new RoomError(400, 'too_long', `Instructions are at most ${LIMITS.instructionsChars} characters.`);
    }
    return clean;
  }

  private insertRoom(name: string, kind: RoomKind = 'room', description = ''): Room {
    const clean = this.checkRoomName(name);
    const id = newId();
    this.db
      .prepare('INSERT INTO rooms (id, name, created_at, kind, description) VALUES (?, ?, ?, ?, ?)')
      .run(id, clean, this.now(), kind, this.checkDescription(description));
    return this.getRoom(id)!;
  }

  private addToRoom(roomId: string, userId: string): void {
    this.db
      .prepare('INSERT OR IGNORE INTO room_members (room_id, user_id, joined_at) VALUES (?, ?, ?)')
      .run(roomId, userId, this.now());
  }

  createRoom(by: User, name: string, description = ''): Room {
    if (by.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only people create rooms.');
    const room = this.db.transaction(() => {
      const r = this.insertRoom(name, 'room', description);
      this.addToRoom(r.id, by.id);
      return r;
    })();
    this.emit({ type: 'members', userId: by.id });
    return room;
  }

  /** The id of the person whose room memberships this member shares: an agent follows its owner. */
  private membershipHolder(user: User): string {
    return user.kind === 'agent' ? user.ownerId! : user.id;
  }

  /**
   * The rooms someone is in. An agent is in its owner's rooms, but never in a direct
   * conversation; as one of its connections it is in that connection's room only.
   */
  roomsFor(user: User): Room[] {
    const rows = this.db
      .prepare(
        `SELECT r.* FROM rooms r JOIN room_members m ON m.room_id = r.id
         WHERE m.user_id = ? AND (? = 'person' OR r.kind != 'direct') AND (? IS NULL OR r.id = ?)
         ORDER BY r.created_at, r.id`,
      )
      .all(this.membershipHolder(user), user.kind, user.roomScope ?? null, user.roomScope ?? null) as Row[];
    return rows.map(toRoom);
  }

  canAccessRoom(user: User, roomId: string): boolean {
    if (user.roomScope && user.roomScope !== roomId) return false;
    return !!this.db
      .prepare(
        `SELECT 1 FROM room_members m JOIN rooms r ON r.id = m.room_id
         WHERE m.room_id = ? AND m.user_id = ? AND (? = 'person' OR r.kind != 'direct')`,
      )
      .get(roomId, this.membershipHolder(user), user.kind);
  }

  private requireRoomAccess(user: User, roomId: string): Room {
    const room = this.getRoom(roomId);
    if (!room || !this.canAccessRoom(user, roomId)) {
      throw new RoomError(404, 'no_room', 'No such room, or you are not a member of it.');
    }
    return room;
  }

  /** People in the room, each followed by the agents they own. A direct conversation has its two people only. */
  membersOf(roomId: string): User[] {
    const people = this.db
      .prepare(
        `SELECT u.* FROM users u JOIN room_members m ON m.user_id = u.id
         WHERE m.room_id = ? ORDER BY m.joined_at, u.id`,
      )
      .all(roomId) as Row[];
    const direct = this.getRoom(roomId)?.kind === 'direct';
    const out: User[] = [];
    for (const p of people.map(toUser)) {
      out.push(p, ...(direct ? [] : this.agentsOf(p.id)));
    }
    return out;
  }

  agentsOf(ownerId: string): User[] {
    const rows = this.db
      .prepare("SELECT * FROM users WHERE kind = 'agent' AND owner_id = ? ORDER BY created_at, id")
      .all(ownerId) as Row[];
    return rows.map(toUser);
  }

  /**
   * A new agent of `owner`. With `roomId` it also gets a first token for that room, for a
   * program set up by hand; without, it is connected later with a connect link.
   */
  createAgent(
    owner: User,
    name: string,
    opts: { description?: string; client?: Client | null; roomId?: string | null } = {},
  ): { agent: User; token: string | null } {
    if (owner.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only a person can own an agent.');
    if (this.agentsOf(owner.id).length >= LIMITS.agentsPerPerson) throw this.oneAgentOnly(owner);
    const room = opts.roomId ? this.requireConnectableRoom(owner, opts.roomId) : null;
    const result = this.db.transaction(() => {
      const agent = this.insertUser('agent', name, owner.id, null);
      this.db
        .prepare('UPDATE users SET description = ?, client = ? WHERE id = ?')
        .run(this.checkInstructions(opts.description ?? ''), this.checkClient(opts.client), agent.id);
      const token = room ? this.insertSession(agent.id, room.id, 'token').token : null;
      return { agent: this.requireUser(agent.id), token };
    })();
    this.emit({ type: 'members', userId: result.agent.id });
    return result;
  }

  private checkClient(client: unknown): Client | null {
    if (client === undefined || client === null || client === '') return null;
    if (client === 'claude' || client === 'antigravity' || client === 'other') return client;
    throw new RoomError(400, 'bad_client', 'Where an agent runs is "claude", "antigravity" or "other".');
  }

  private requireOwnAgent(owner: User, agentId: string): User {
    const agent = this.getUser(agentId);
    if (!agent || agent.kind !== 'agent' || agent.ownerId !== owner.id) {
      throw new RoomError(404, 'not_found', 'No such agent of yours.');
    }
    return agent;
  }

  /** The room, when `owner` is in it and an agent can be connected to it. */
  private requireConnectableRoom(owner: User, roomId: string): Room {
    const room = this.requireRoomAccess(owner, roomId);
    if (room.kind === 'direct') {
      throw new RoomError(400, 'no_agents_here', 'Agents do not take part in direct conversations.');
    }
    return room;
  }

  /**
   * Stores a new credential for the agent in one room and returns its token. A room has one
   * connection per agent, so the connection the room had ends: `replaced` names it, for
   * `sessionsEnded` once the caller's transaction is through.
   */
  private insertSession(agentId: string, roomId: string, label: string): { token: string; replaced: string[] } {
    const token = newToken('ara');
    const now = this.now();
    const earlier = this.db
      .prepare('SELECT id FROM agent_sessions WHERE agent_id = ? AND room_id = ?')
      .all(agentId, roomId) as { id: string }[];
    this.db.prepare('DELETE FROM agent_sessions WHERE agent_id = ? AND room_id = ?').run(agentId, roomId);
    this.db
      .prepare(
        'INSERT INTO agent_sessions (id, agent_id, room_id, label, token_hash, created_at, active_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(newId(), agentId, roomId, String(label || 'computer').slice(0, 80), hashToken(token), now, now);
    this.db
      .prepare('UPDATE room_members SET agent_idle_at = NULL WHERE room_id = ? AND user_id = (SELECT owner_id FROM users WHERE id = ?)')
      .run(roomId, agentId);
    return { token, replaced: earlier.map((r) => r.id) };
  }

  /** Tells everyone listening that these connections of an agent in a room are gone. */
  private sessionsEnded(agentId: string, roomId: string, sessionIds: string[]): void {
    // What the ended connection's program said the agent was doing is no longer shown.
    const agent = sessionIds.length ? this.getUser(agentId) : null;
    if (agent) this.setActivity(agent, roomId, null);
    for (const sessionId of sessionIds) {
      this.programs.delete(sessionId);
      this.seenWritten.delete(sessionId);
      this.activeWritten.delete(sessionId);
      this.emit({ type: 'session-removed', agentId, sessionId, roomId });
    }
    if (sessionIds.length) this.emit({ type: 'members', userId: agentId });
  }

  /** A token for a program set up by hand to speak as the agent in one room. It takes the room's connection over. */
  rotateAgentToken(owner: User, agentId: string, roomId: string): string {
    this.requireOwnAgent(owner, agentId);
    const room = this.requireConnectableRoom(owner, roomId);
    const { token, replaced } = this.insertSession(agentId, room.id, 'token');
    this.sessionsEnded(agentId, room.id, replaced);
    this.emit({ type: 'members', userId: agentId });
    return token;
  }

  /** The agent's connections, one per room it is connected to, newest first. */
  sessionsOf(agentId: string): AgentSession[] {
    const rows = this.db
      .prepare('SELECT * FROM agent_sessions WHERE agent_id = ? ORDER BY created_at DESC, id')
      .all(agentId) as Row[];
    return rows.map(toSession);
  }

  /** The rooms an agent was disconnected from for being idle and has not been connected to again, with when. */
  idleRoomsOf(agent: User): Record<string, number> {
    const rows = this.db
      .prepare('SELECT room_id, agent_idle_at FROM room_members WHERE user_id = ? AND agent_idle_at IS NOT NULL')
      .all(agent.ownerId) as { room_id: string; agent_idle_at: number }[];
    return Object.fromEntries(rows.map((r) => [r.room_id, r.agent_idle_at]));
  }

  /** One of an owner's agent's connections, or a refusal when it is not theirs. */
  ownSession(owner: User, agentId: string, sessionId: string): AgentSession {
    this.requireOwnAgent(owner, agentId);
    const found = this.sessionsOf(agentId).find((s) => s.id === sessionId);
    if (!found) throw new RoomError(404, 'not_found', 'No such connection.');
    return found;
  }

  private programs = new Map<string, string>();

  /**
   * Notes which program speaks through a connection and its version, as the program itself
   * says with each request. Written down when it changes, and the owner's page is told.
   */
  noteProgram(sessionId: string, program: string, version: string): void {
    const said = `${program}/${version}`;
    if (this.programs.get(sessionId) === said) return;
    this.programs.set(sessionId, said);
    const info = this.db
      .prepare(
        `UPDATE agent_sessions SET program = ?, program_version = ?
         WHERE id = ? AND (program IS NOT ? OR program_version IS NOT ?)`,
      )
      .run(program, version, sessionId, program, version);
    if (!info.changes) return;
    const row = this.db.prepare('SELECT agent_id, label FROM agent_sessions WHERE id = ?').get(sessionId) as
      | { agent_id: string; label: string }
      | undefined;
    if (!row) return;
    // Kept with the agent too, where it outlasts the connection.
    this.db
      .prepare(
        `INSERT INTO agent_programs (agent_id, program, version, label, seen_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (agent_id, program) DO UPDATE SET version = excluded.version, label = excluded.label, seen_at = excluded.seen_at`,
      )
      .run(row.agent_id, program, version, row.label, this.now());
    this.emit({ type: 'members', userId: row.agent_id });
  }

  /** What each kind of program last said of itself while speaking for an agent. */
  programsOf(agentId: string): { program: string; version: string; label: string }[] {
    return this.db.prepare('SELECT program, version, label FROM agent_programs WHERE agent_id = ? ORDER BY program').all(agentId) as {
      program: string;
      version: string;
      label: string;
    }[];
  }

  /** Disconnects the agent from one room: that connection's token stops working at once. */
  removeSession(owner: User, agentId: string, sessionId: string): void {
    this.requireOwnAgent(owner, agentId);
    this.dropConnection(agentId, sessionId);
  }

  /** A program ends the connection it speaks through, as when its person disconnects it there. */
  endOwnSession(agent: User, sessionId: string): void {
    this.dropConnection(agent.id, sessionId);
  }

  private dropConnection(agentId: string, sessionId: string): void {
    const row = this.db.prepare('SELECT room_id FROM agent_sessions WHERE id = ? AND agent_id = ?').get(sessionId, agentId) as
      | { room_id: string }
      | undefined;
    if (!row) throw new RoomError(404, 'not_found', 'No such connection.');
    this.db.prepare('DELETE FROM agent_sessions WHERE id = ?').run(sessionId);
    this.sessionsEnded(agentId, row.room_id, [sessionId]);
  }

  /**
   * Ends every connection nothing has passed through for `idleMs`, as if its owner had
   * disconnected it, and returns how many. The agent is connected to that room again with a new
   * connect link. A connection whose agent waits for its owner to answer a request there is not idle.
   */
  sweepIdleAgents(idleMs: number): number {
    const now = this.now();
    const idle = this.db
      .prepare(
        `SELECT s.id, s.agent_id, s.room_id FROM agent_sessions s
         WHERE COALESCE(s.active_at, s.last_seen_at, s.created_at) <= ?
           AND NOT EXISTS (
             SELECT 1 FROM approvals a
             WHERE a.agent_id = s.agent_id AND a.status = 'pending' AND a.kind IN ('ask', 'tool', 'post')
               AND (a.room_id IS NULL OR a.room_id = s.room_id))`,
      )
      .all(now - idleMs) as { id: string; agent_id: string; room_id: string }[];
    for (const s of idle) {
      this.db.transaction(() => {
        this.db.prepare('DELETE FROM agent_sessions WHERE id = ?').run(s.id);
        this.db
          .prepare('UPDATE room_members SET agent_idle_at = ? WHERE room_id = ? AND user_id = (SELECT owner_id FROM users WHERE id = ?)')
          .run(now, s.room_id, s.agent_id);
      })();
      this.sessionsEnded(s.agent_id, s.room_id, [s.id]);
    }
    return idle.length;
  }

  private activeWritten = new Map<string, number>();

  /** Notes that something passed between the room and a computer: a message, a reply, a tool call. */
  markActive(sessionId: string): void {
    const now = this.now();
    if (now - (this.activeWritten.get(sessionId) ?? 0) < SEEN_WRITE_EVERY) return;
    this.activeWritten.set(sessionId, now);
    this.db.prepare('UPDATE agent_sessions SET active_at = ? WHERE id = ?').run(now, sessionId);
  }

  private seenWritten = new Map<string, number>();

  /** Notes that a computer was just heard from. */
  touchSession(sessionId: string): void {
    const now = this.now();
    if (now - (this.seenWritten.get(sessionId) ?? 0) < SEEN_WRITE_EVERY) return;
    this.seenWritten.set(sessionId, now);
    this.db.prepare('UPDATE agent_sessions SET last_seen_at = ? WHERE id = ?').run(now, sessionId);
  }

  /** Changes what its owner says about an agent. */
  updateAgent(
    owner: User,
    agentId: string,
    change: { name?: string; description?: string; client?: Client | null; reviewReplies?: boolean },
  ): User {
    const agent = this.requireOwnAgent(owner, agentId);
    this.db.transaction(() => {
      if (change.name !== undefined) this.rename(agent, change.name);
      if (change.description !== undefined) {
        this.db.prepare('UPDATE users SET description = ? WHERE id = ?').run(this.checkInstructions(change.description), agent.id);
      }
      if (change.client !== undefined) {
        this.db.prepare('UPDATE users SET client = ? WHERE id = ?').run(this.checkClient(change.client), agent.id);
      }
      if (change.reviewReplies !== undefined) {
        this.db.prepare('UPDATE users SET review_replies = ? WHERE id = ?').run(change.reviewReplies ? 1 : 0, agent.id);
      }
    })();
    this.emit({ type: 'members', userId: agent.id });
    return this.requireUser(agent.id);
  }

  /** A person's own description of themself. */
  updateProfile(person: User, change: { name?: string; description?: string }): User {
    if (person.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only people have a profile here.');
    this.db.transaction(() => {
      if (change.name !== undefined) this.rename(person, change.name);
      if (change.description !== undefined) {
        this.db.prepare('UPDATE users SET description = ? WHERE id = ?').run(this.checkDescription(change.description), person.id);
      }
    })();
    this.emit({ type: 'members', userId: person.id });
    return this.requireUser(person.id);
  }

  /** Gives a person or an agent a new name that fits the naming rule and nobody else has. */
  private rename(user: User, name: string): void {
    const clean = name.trim();
    if (clean === user.name) return;
    if (!NAME_PATTERN.test(clean)) {
      throw new RoomError(400, 'bad_name', 'Names are 2 to 30 characters: letters, digits, "-" and "_", starting with a letter or digit.');
    }
    const taken = this.db.prepare('SELECT id FROM users WHERE name_key = ?').get(clean.toLowerCase()) as
      | { id: string }
      | undefined;
    if (taken && taken.id !== user.id) throw new RoomError(409, 'name_taken', `The name "${clean}" is already in use.`);
    this.db.prepare('UPDATE users SET name = ?, name_key = ? WHERE id = ?').run(clean, clean.toLowerCase(), user.id);
  }

  /** Records that the person finished or skipped the welcome steps. */
  markOnboarded(person: User): void {
    this.db.prepare('UPDATE users SET onboarded_at = COALESCE(onboarded_at, ?) WHERE id = ?').run(this.now(), person.id);
  }

  private userByName(name: string): User | null {
    const r = this.db.prepare('SELECT * FROM users WHERE name_key = ?').get(name.trim().toLowerCase()) as Row | undefined;
    return r ? toUser(r) : null;
  }

  /**
   * A single-use ticket that lets a program become the agent `name` of `owner` in one room,
   * valid for 15 minutes. The agent is created when the ticket is used; an agent the owner
   * already has under that name gets fresh credentials for the room instead.
   */
  createPairTicket(owner: User, name: string, roomId: string): { ticket: string; name: string; room: Room } {
    if (owner.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only a person can own an agent.');
    const room = this.requireConnectableRoom(owner, roomId);
    const clean = name.trim();
    if (!NAME_PATTERN.test(clean)) {
      throw new RoomError(400, 'bad_name', 'Names are 2 to 30 characters: letters, digits, "-" and "_", starting with a letter or digit.');
    }
    const existing = this.userByName(clean);
    if (existing && (existing.kind !== 'agent' || existing.ownerId !== owner.id)) {
      throw new RoomError(409, 'name_taken', `The name "${clean}" is already in use.`);
    }
    if (!existing && this.agentsOf(owner.id).length >= LIMITS.agentsPerPerson) throw this.oneAgentOnly(owner);
    const ticket = newToken('art');
    const now = this.now();
    this.db
      .prepare(
        'INSERT INTO pair_tickets (token_hash, owner_id, agent_name, room_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(hashToken(ticket), owner.id, existing?.name ?? clean, room.id, now, now + PAIR_TICKET_TTL);
    return { ticket, name: existing?.name ?? clean, room };
  }

  /** A ticket's row with its owner and room, while it can still be used and its owner is still in the room. */
  private usableTicket(ticket: string): { row: Row; owner: User; room: Room } {
    const row = this.db.prepare('SELECT * FROM pair_tickets WHERE token_hash = ?').get(hashToken(ticket ?? '')) as
      | Row
      | undefined;
    const owner = row ? this.getUser(row.owner_id as string) : null;
    const room = row?.room_id ? this.getRoom(row.room_id as string) : null;
    if (!row || row.used_at !== null || (row.expires_at as number) <= this.now() || !owner || !room || !this.canAccessRoom(owner, room.id)) {
      throw new RoomError(404, 'bad_ticket', 'This connect link is not valid: it was used already, or it expired.');
    }
    return { row, owner, room };
  }

  /** The refusal for a person who already has their agent: each person has one. */
  private oneAgentOnly(owner: User): RoomError {
    const mine = this.agentsOf(owner.id)[0];
    return new RoomError(
      409,
      'one_agent',
      mine ? `You already have an agent, ${mine.name}. Connect it to this room instead.` : 'Each person has one agent.',
    );
  }

  /** What a ticket would connect, without using it up: for a confirmation shown before pairing. */
  peekPairTicket(ticket: string): { agent: string; owner: string; room: string; rooms: string[] } {
    const { row, owner, room } = this.usableTicket(ticket);
    return { agent: row.agent_name as string, owner: owner.name, room: room.name, rooms: [room.name] };
  }

  /**
   * Trades a ticket for a token of the agent's own in the ticket's room, as the connection
   * named `label`. The ticket stops working, and so does the connection that room had; the
   * agent's connections to other rooms keep theirs.
   */
  redeemPairTicket(ticket: string, label = 'computer'): { agent: User; token: string; room: Room } {
    const result = this.db.transaction(() => {
      const { row, owner, room } = this.usableTicket(ticket);
      const existing = this.userByName(row.agent_name as string);
      let agent: User;
      if (existing) {
        if (existing.kind !== 'agent' || existing.ownerId !== owner.id) {
          throw new RoomError(409, 'name_taken', `The name "${existing.name}" is already in use.`);
        }
        agent = existing;
      } else {
        // Another link may have made the person's agent since this one was given out.
        if (this.agentsOf(owner.id).length >= LIMITS.agentsPerPerson) throw this.oneAgentOnly(owner);
        agent = this.insertUser('agent', row.agent_name as string, owner.id, null);
      }
      const { token, replaced } = this.insertSession(agent.id, room.id, label);
      this.db.prepare('UPDATE pair_tickets SET used_at = ? WHERE token_hash = ?').run(this.now(), row.token_hash);
      return { agent, token, room, replaced };
    })();
    this.sessionsEnded(result.agent.id, result.room.id, result.replaced);
    this.emit({ type: 'members', userId: result.agent.id });
    return { agent: result.agent, token: result.token, room: result.room };
  }

  /**
   * The agent a token speaks for, limited to the room of the connection that holds the token,
   * and which connection that is.
   */
  agentForToken(token: string): { agent: User; sessionId: string; roomId: string } | null {
    if (!token) return null;
    const r = this.db
      .prepare(
        `SELECT u.*, s.id AS session_id, s.room_id AS session_room FROM agent_sessions s JOIN users u ON u.id = s.agent_id
         WHERE s.token_hash = ? AND u.kind = 'agent' AND s.room_id IS NOT NULL`,
      )
      .get(hashToken(token)) as Row | undefined;
    if (!r) return null;
    const roomId = r.session_room as string;
    return { agent: { ...toUser(r), roomScope: roomId }, sessionId: r.session_id as string, roomId };
  }

  userForAgentToken(token: string): User | null {
    return this.agentForToken(token)?.agent ?? null;
  }

  // ---------------------------------------------------------------- invites and sessions

  private insertInvite(kind: InvitePeek['kind'], roomId: string | null, userId: string | null): string {
    const token = newToken('ari');
    const now = this.now();
    this.db
      .prepare(
        'INSERT INTO invites (token_hash, kind, room_id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(hashToken(token), kind, roomId, userId, now, now + INVITE_TTL);
    return token;
  }

  hasUsers(): boolean {
    return !!this.db.prepare('SELECT 1 FROM users LIMIT 1').get();
  }

  /**
   * While the server has no members, returns a fresh single-use invite that creates
   * the first person and the first room. Returns null once anyone has joined.
   */
  ensureSetupInvite(): string | null {
    if (this.hasUsers()) return null;
    this.db.prepare("DELETE FROM invites WHERE kind = 'setup'").run();
    return this.insertInvite('setup', null, null);
  }

  /** A single-use invite for a new person to join `roomId`. */
  createInvite(by: User, roomId: string): string {
    if (by.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only people invite people.');
    this.requireRoomAccess(by, roomId);
    return this.insertInvite('person', roomId, null);
  }

  /** A single-use link that signs the same person in on another device. */
  createDeviceLink(user: User): string {
    if (user.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only people sign in with links.');
    return this.insertInvite('device', null, user.id);
  }

  private liveInvite(token: string): Row {
    const r = this.db.prepare('SELECT * FROM invites WHERE token_hash = ?').get(hashToken(token ?? '')) as
      | Row
      | undefined;
    if (!r || r.used_at !== null || (r.expires_at as number) <= this.now()) {
      throw new RoomError(404, 'bad_invite', 'This invite link is not valid: it was used already, or it expired.');
    }
    return r;
  }

  peekInvite(token: string): InvitePeek {
    const r = this.liveInvite(token);
    return {
      kind: r.kind as InvitePeek['kind'],
      roomName: r.room_id ? (this.getRoom(r.room_id as string)?.name ?? null) : null,
      userName: r.user_id ? (this.getUser(r.user_id as string)?.name ?? null) : null,
    };
  }

  /**
   * Uses up an invite and signs the person in.
   *
   * A room invite makes a new person, unless the one opening it is known already: signed in
   * (`as.user`), or arriving with a provider account that is linked to someone (`as.identity`).
   * That person then joins the room as themselves. A provider account that is new gets
   * linked to whoever the invite signs in.
   */
  redeemInvite(
    token: string,
    input: { name?: string; roomName?: string },
    as: { user?: User | null; identity?: Identity } = {},
  ): { user: User; sessionToken: string; roomId: string | null } {
    const result = this.db.transaction(() => {
      const inv = this.liveInvite(token);
      let roomId: string | null = null;
      const known = as.user ?? (as.identity ? this.userForIdentity(as.identity.provider, as.identity.subject) : null);
      const newPerson = () =>
        input.name?.trim() || !as.identity
          ? this.insertUser('person', input.name ?? '', null, null)
          : this.insertUser('person', this.freeName(as.identity.suggestedName ?? as.identity.label), null, null);

      let user: User;
      if (inv.kind === 'device') {
        user = this.requireUser(inv.user_id as string);
      } else if (inv.kind === 'person') {
        user = known ?? newPerson();
        roomId = inv.room_id as string;
        this.addToRoom(roomId, user.id);
      } else {
        if (this.hasUsers()) throw new RoomError(409, 'already_set_up', 'This server is set up already.');
        user = newPerson();
        const room = this.insertRoom(input.roomName?.trim() || 'Room');
        roomId = room.id;
        this.addToRoom(room.id, user.id);
      }
      if (as.identity) this.linkIdentity(user, as.identity);
      this.db.prepare('UPDATE invites SET used_at = ? WHERE token_hash = ?').run(this.now(), inv.token_hash);
      return { user, sessionToken: this.createSession(user.id), roomId };
    })();
    this.emit({ type: 'members', userId: result.user.id });
    return result;
  }

  /**
   * Signs in with a provider account. An account nobody has linked yet makes a new person,
   * named from the account, who starts with no rooms: rooms come from creating one or
   * from someone's invite.
   */
  signInWithIdentity(identity: Identity): { user: User; sessionToken: string; isNew: boolean } {
    return this.db.transaction(() => {
      const known = this.userForIdentity(identity.provider, identity.subject);
      const user =
        known ?? this.insertUser('person', this.freeName(identity.suggestedName ?? identity.label), null, null);
      if (!known) this.linkIdentity(user, identity);
      return { user, sessionToken: this.createSession(user.id), isNew: !known };
    })();
  }

  // ---------------------------------------------------------------- provider accounts

  /** A name that fits the naming rule and is not in use, made from what a provider calls the person. */
  private freeName(wanted: string): string {
    let base = wanted.split('@')[0]!.replace(/[^A-Za-z0-9_-]/g, '').replace(/^[_-]+/, '').slice(0, 26);
    if (base.length < 2) base = 'member';
    for (let n = 1; ; n++) {
      const candidate = n === 1 ? base : `${base}${n}`;
      if (!this.db.prepare('SELECT 1 FROM users WHERE name_key = ?').get(candidate.toLowerCase())) return candidate;
    }
  }

  userForIdentity(provider: string, subject: string): User | null {
    const r = this.db
      .prepare(
        `SELECT u.* FROM users u JOIN identities i ON i.user_id = u.id
         WHERE i.provider = ? AND i.subject = ? AND u.kind = 'person'`,
      )
      .get(provider, subject) as Row | undefined;
    return r ? toUser(r) : null;
  }

  /** Lets `user` sign in with this provider account from now on. One account belongs to one person. */
  linkIdentity(user: User, identity: Identity): void {
    if (user.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only people sign in with provider accounts.');
    const owner = this.userForIdentity(identity.provider, identity.subject);
    if (owner && owner.id !== user.id) {
      throw new RoomError(409, 'already_linked', `That account already signs in as ${owner.name}.`);
    }
    this.db
      .prepare(
        `INSERT INTO identities (provider, subject, user_id, label, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (provider, subject) DO UPDATE SET label = excluded.label`,
      )
      .run(identity.provider, identity.subject, user.id, identity.label.slice(0, 200), this.now());
  }

  identitiesOf(userId: string): { provider: string; label: string }[] {
    return this.db
      .prepare('SELECT provider, label FROM identities WHERE user_id = ? ORDER BY created_at, provider')
      .all(userId) as { provider: string; label: string }[];
  }

  unlinkIdentities(user: User, provider: string): void {
    this.db.prepare('DELETE FROM identities WHERE user_id = ? AND provider = ?').run(user.id, provider);
  }

  createSession(userId: string): string {
    const token = newToken('ars');
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, created_at) VALUES (?, ?, ?)')
      .run(hashToken(token), userId, this.now());
    return token;
  }

  userForSession(token: string): User | null {
    if (!token) return null;
    const r = this.db
      .prepare(
        `SELECT u.* FROM users u JOIN sessions s ON s.user_id = u.id
         WHERE s.token_hash = ? AND u.kind = 'person'`,
      )
      .get(hashToken(token)) as Row | undefined;
    return r ? toUser(r) : null;
  }

  endSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  // ---------------------------------------------------------------- messages

  private checkPostRate(sender: User): void {
    const limit = sender.kind === 'agent' ? LIMITS.agentPostsPerMinute : LIMITS.personPostsPerMinute;
    const now = this.now();
    const recent = (this.postTimes.get(sender.id) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= limit) {
      throw new RoomError(429, 'slow_down', `Too many messages: at most ${limit} a minute.`);
    }
    recent.push(now);
    this.postTimes.set(sender.id, recent);
  }

  /** Members of the room that `text` @mentions, in order of first mention. */
  /**
   * Members of the room that `text` @mentions, in order of first mention. @everyone names every
   * person, and the writer's own agents: other people's agents would each need their owner's Allow.
   */
  private mentioned(roomId: string, text: string, sender?: User): User[] {
    const members = this.membersOf(roomId);
    const byKey = new Map(members.map((u) => [u.name.toLowerCase(), u]));
    const seen = new Map<string, User>();
    for (const m of text.matchAll(MENTION_PATTERN)) {
      const key = m[1]!.toLowerCase();
      if (key === EVERYONE) {
        for (const u of members) {
          if (u.kind === 'person' || (sender && u.ownerId === sender.id)) seen.set(u.id, u);
        }
        continue;
      }
      const u = byKey.get(key);
      if (u) seen.set(u.id, u);
    }
    return [...seen.values()];
  }

  /** True when `text` names the person, one of their agents, or everyone. */
  private namesPerson(text: string, person: User): boolean {
    const names = new Set([person.name, ...this.agentsOf(person.id).map((a) => a.name)].map((n) => n.toLowerCase()));
    for (const m of text.matchAll(MENTION_PATTERN)) {
      const key = m[1]!.toLowerCase();
      if (key === EVERYONE || names.has(key)) return true;
    }
    return false;
  }

  postMessage(
    sender: User,
    roomId: string,
    text: string,
    opts: { replyTo?: number | null; files?: string[] } = {},
  ): Message {
    const room = this.requireRoomAccess(sender, roomId);
    const files = this.checkMessageFiles(sender, room.id, opts.files ?? []);
    const replyTo = opts.replyTo ?? null;
    if (replyTo !== null && this.getMessage(replyTo)?.roomId !== room.id) {
      throw new RoomError(400, 'bad_reply', 'The message being answered is not in this room.');
    }
    const clean = String(text ?? '').replace(/\r\n?/g, '\n').trim();
    if (!clean && !files.length) throw new RoomError(400, 'empty', 'The message is empty.');
    if (clean.length > LIMITS.messageChars) {
      throw new RoomError(400, 'too_long', `Messages are at most ${LIMITS.messageChars} characters.`);
    }
    this.checkPostRate(sender);

    const events: ServerEvent[] = [];
    const message = this.db.transaction(() => {
      const now = this.now();
      const info = this.db
        .prepare('INSERT INTO messages (room_id, sender_id, text, created_at, reply_to) VALUES (?, ?, ?, ?, ?)')
        .run(room.id, sender.id, clean, now, replyTo);
      const msg: Message = {
        id: Number(info.lastInsertRowid),
        roomId: room.id,
        senderId: sender.id,
        text: clean,
        createdAt: now,
        replyTo,
      };
      for (const f of files) this.db.prepare('UPDATE files SET message_id = ? WHERE id = ?').run(msg.id, f.id);
      // A person has read what they wrote themself.
      if (sender.kind === 'person') {
        this.db
          .prepare('UPDATE room_members SET last_read_id = MAX(last_read_id, ?) WHERE room_id = ? AND user_id = ?')
          .run(msg.id, room.id, sender.id);
      }
      events.push({ type: 'message', message: msg });

      const release = (agent: User, addressed: boolean, authority: 'owner' | 'request' = 'owner') => {
        const deliveryId = newId();
        this.db
          .prepare(
            `INSERT INTO deliveries (id, message_id, agent_id, status, authority, approval_id, created_at, addressed)
             VALUES (?, ?, ?, 'ready', ?, NULL, ?, ?)`,
          )
          .run(deliveryId, msg.id, agent.id, authority, now, addressed ? 1 : 0);
        events.push({ type: 'delivery', delivery: this.getDelivery(deliveryId)! });
      };

      const mentions = this.mentioned(room.id, clean, sender);
      // A person who answers an agent's message with Reply speaks to that agent, with or without a tag.
      const answered = sender.kind === 'person' && replyTo !== null ? this.getMessage(replyTo) : null;
      const answeredAgent = answered?.senderId ? this.getUser(answered.senderId) : null;
      if (answeredAgent?.kind === 'agent' && this.canAccessRoom(answeredAgent, room.id) && !mentions.some((u) => u.id === answeredAgent.id)) {
        mentions.push(answeredAgent);
      }
      // A person's message that names nobody goes on with the agent that just spoke to them,
      // when there is one, and is open to their own agents otherwise. Either way the agent
      // decides whether to answer. An agent's message that names nobody reaches no agent, so
      // agents cannot set each other off.
      if (!mentions.length && sender.kind === 'person' && room.kind !== 'direct') {
        const followed = answered ? null : this.followedAgent(room.id, sender, msg.id, now);
        if (followed) release(followed.agent, false, followed.agent.ownerId === sender.id ? 'owner' : 'request');
        else for (const agent of this.agentsOf(sender.id)) release(agent, false);
      }

      // Someone else's mention reaches the agent at once, as a request: the agent answers what
      // it can and asks its owner before sharing anything of theirs. Only a long run of agents
      // talking to each other puts a mention back behind the owner's OK, in auto mode too.
      const run = sender.kind === 'agent' ? this.agentRun(room.id) : 0;
      for (const agent of mentions) {
        if (agent.kind !== 'agent' || agent.id === sender.id) continue;
        const deliveryId = newId();
        if (sender.id === agent.ownerId) {
          release(agent, true);
        } else if (run < (this.approvalMode(agent.ownerId, room.id) === 'auto' ? AUTO_AGENT_RUN_LIMIT : AGENT_RUN_LIMIT)) {
          release(agent, true, 'request');
        } else {
          const approval = this.insertApproval({
            kind: 'relay',
            agent,
            roomId: room.id,
            requesterId: sender.id,
            messageId: msg.id,
            title: `${sender.name} asks ${agent.name}`,
            detail: clean,
            ttlMs: MESSAGE_APPROVAL_TTL,
          });
          this.db
            .prepare(
              `INSERT INTO deliveries (id, message_id, agent_id, status, authority, approval_id, created_at)
               VALUES (?, ?, ?, 'held', 'approved', ?, ?)`,
            )
            .run(deliveryId, msg.id, agent.id, approval.id, now);
          events.push({ type: 'approval', approval, answeredInline: false });
        }
      }
      return msg;
    })();
    if (sender.kind === 'agent') this.setTyping(sender, room.id, false);
    for (const e of events) this.emit(e);
    return message;
  }

  /**
   * The agent a person's untagged message most likely goes on talking to: the one that wrote
   * the last message in the room before it, the person's own aside, when that message was for
   * them (it answers one of theirs, or tags them) and is recent. `beforeId` and `at` are the
   * untagged message's id and time.
   */
  private followedAgent(roomId: string, person: User, beforeId: number, at: number): { agent: User; messageId: number } | null {
    const row = this.db
      .prepare(
        `SELECT * FROM messages WHERE room_id = ? AND id < ? AND sender_id IS NOT NULL AND sender_id != ?
         ORDER BY id DESC LIMIT 1`,
      )
      .get(roomId, beforeId, person.id) as Row | undefined;
    if (!row) return null;
    const last = toMessage(row);
    const agent = this.getUser(last.senderId!);
    if (!agent || agent.kind !== 'agent' || at - last.createdAt > FOLLOW_UP_TTL || !this.canAccessRoom(agent, roomId)) return null;
    const answered = last.replyTo !== null ? this.getMessage(last.replyTo) : null;
    const isForThem = answered?.senderId === person.id || this.mentioned(roomId, last.text, agent).some((u) => u.id === person.id);
    return isForThem ? { agent, messageId: last.id } : null;
  }

  /**
   * For a message handed to an agent without a tag: the agent's own message it most likely
   * follows, or null when its writer wrote it to nobody in particular.
   */
  followedBy(delivery: Delivery): number | null {
    if (delivery.addressed) return null;
    const message = this.getMessage(delivery.messageId);
    const sender = message?.senderId ? this.getUser(message.senderId) : null;
    if (!message || !sender || sender.kind !== 'person') return null;
    const followed = this.followedAgent(message.roomId, sender, message.id, message.createdAt);
    return followed?.agent.id === delivery.agentId ? followed.messageId : null;
  }

  /** How many of the room's latest messages in a row agents wrote, with no person in between. */
  private agentRun(roomId: string): number {
    const rows = this.db
      .prepare(
        `SELECT u.kind FROM messages m LEFT JOIN users u ON u.id = m.sender_id
         WHERE m.room_id = ? AND m.sender_id IS NOT NULL ORDER BY m.id DESC LIMIT ?`,
      )
      .all(roomId, AUTO_AGENT_RUN_LIMIT + 1) as { kind: string }[];
    let run = 0;
    for (const r of rows) {
      if (r.kind !== 'agent') break;
      run++;
    }
    return run;
  }

  /** Writes a line of the room's own, and returns its message id. */
  private postSystem(roomId: string, text: string): number {
    const now = this.now();
    const info = this.db
      .prepare('INSERT INTO messages (room_id, sender_id, text, created_at) VALUES (?, NULL, ?, ?)')
      .run(roomId, text, now);
    this.emit({
      type: 'message',
      message: { id: Number(info.lastInsertRowid), roomId, senderId: null, text, createdAt: now, replyTo: null },
    });
    return Number(info.lastInsertRowid);
  }

  getMessage(id: number): Message | null {
    const r = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Row | undefined;
    return r ? toMessage(r) : null;
  }

  /** A page of the room's messages, oldest first, ending just before message id `before`. */
  history(viewer: User, roomId: string, opts: { before?: number; limit?: number } = {}): Message[] {
    this.requireRoomAccess(viewer, roomId);
    const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? LIMITS.historyPage)), LIMITS.historyPageMax);
    const before = opts.before && opts.before > 0 ? opts.before : Number.MAX_SAFE_INTEGER;
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE room_id = ? AND id < ? ORDER BY id DESC LIMIT ?')
      .all(roomId, before, limit) as Row[];
    return rows.map(toMessage).reverse();
  }

  /** Which agents a message was addressed to, and where each hand-over stands. */
  relaysFor(messageId: number): RelayView[] {
    const rows = this.db
      .prepare('SELECT agent_id, status, addressed, approval_id FROM deliveries WHERE message_id = ? ORDER BY created_at, id')
      .all(messageId) as Row[];
    return rows.map((r) => ({
      agentId: r.agent_id as string,
      status: r.status as DeliveryStatus,
      addressed: r.addressed !== 0,
      approved: r.approval_id !== null,
    }));
  }

  /**
   * What was said in the room since the agent last spoke or was handed a message, up to
   * this delivery's message, oldest first: the background it gets with the delivery. Each
   * message is shown as that agent may see it, so a held request stays withheld.
   */
  backgroundFor(delivery: Delivery): AgentMessageView[] {
    const agent = this.requireUser(delivery.agentId);
    const message = this.getMessage(delivery.messageId);
    if (!message) return [];
    const previous = this.db
      .prepare(
        `SELECT MAX(m.id) AS id FROM messages m
         WHERE m.room_id = ? AND m.id < ?
           AND (m.sender_id = ? OR m.id IN (
             SELECT message_id FROM deliveries WHERE agent_id = ? AND status = 'delivered'))`,
      )
      .get(message.roomId, message.id, agent.id, agent.id) as { id: number | null };
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE room_id = ? AND id > ? AND id < ? ORDER BY id DESC LIMIT ?')
      .all(message.roomId, previous.id ?? 0, message.id, LIMITS.backgroundMessages) as Row[];
    return rows.map(toMessage).reverse().map((m) => this.viewForAgent(agent, m));
  }

  /**
   * A message as one agent is allowed to see it. The text of a request held for the agent's
   * owner stays withheld until the owner allows it.
   */
  viewForAgent(agent: User, m: Message): AgentMessageView {
    const room = this.getRoom(m.roomId);
    const sender = m.senderId ? this.getUser(m.senderId) : null;
    const d = this.db
      .prepare('SELECT * FROM deliveries WHERE message_id = ? AND agent_id = ?')
      .get(m.id, agent.id) as Row | undefined;
    const delivery = d ? toDelivery(d) : null;

    let authority: Authority;
    if (!sender) authority = 'system';
    else if (sender.id === agent.id) authority = 'self';
    else if (sender.id === agent.ownerId) authority = 'owner';
    else if (!delivery) authority = 'context';
    else if (delivery.status === 'held') authority = 'held';
    else if (delivery.status === 'ready' || delivery.status === 'delivered') {
      authority = delivery.authority === 'request' ? 'request' : 'approved';
    }
    else authority = 'declined';

    const withheld = authority === 'held' || authority === 'declined';
    return {
      id: m.id,
      room: room?.name ?? m.roomId,
      sender: sender
        ? {
            name: sender.name,
            kind: sender.kind,
            owner: sender.ownerId ? (this.getUser(sender.ownerId)?.name ?? null) : null,
          }
        : { name: 'room', kind: 'system', owner: null },
      authority,
      addressed_to_you: !!delivery && delivery.addressed,
      text: withheld ? null : m.text,
      withheld,
      reply_to: m.replyTo,
      attachments: withheld
        ? []
        : this.filesOf(m.id).map((f) => ({ id: f.id, name: f.name, mime: f.mime, kind: f.kind, size: f.size })),
      created_at: new Date(m.createdAt).toISOString(),
    };
  }

  // ---------------------------------------------------------------- deliveries

  getDelivery(id: string): Delivery | null {
    const r = this.db.prepare('SELECT * FROM deliveries WHERE id = ?').get(id) as Row | undefined;
    return r ? toDelivery(r) : null;
  }

  /** Messages released to the agent that it has not acknowledged yet, oldest first: in one room, or in all. */
  pendingDeliveries(agentId: string, roomId?: string): Delivery[] {
    this.db
      .prepare(
        "UPDATE deliveries SET status = 'expired' WHERE agent_id = ? AND status = 'ready' AND addressed = 0 AND created_at <= ?",
      )
      .run(agentId, this.now() - OPEN_MESSAGE_TTL);
    const rows = this.db
      .prepare(
        `SELECT d.* FROM deliveries d JOIN messages m ON m.id = d.message_id JOIN rooms r ON r.id = m.room_id
         WHERE d.agent_id = ? AND d.status = 'ready' AND r.kind != 'direct' AND (? IS NULL OR m.room_id = ?)
         ORDER BY d.message_id`,
      )
      .all(agentId, roomId ?? null, roomId ?? null) as Row[];
    return rows.map(toDelivery);
  }

  // ---------------------------------------------------------------- what an agent is doing

  /**
   * Shows in a room what the agent is doing there, or with null that it is doing nothing.
   * What is shown goes away by itself after a while unless it is set again.
   */
  setActivity(agent: User, roomId: string, next: Activity | null): void {
    if (agent.kind !== 'agent') return;
    const key = `${agent.id} ${roomId}`;
    const before = this.activity.get(key)?.activity ?? null;
    if (next) {
      if (!this.canAccessRoom(agent, roomId)) return;
      // A message of another room is not named here.
      if (next.kind === 'message' && this.getMessage(next.messageId)?.roomId !== roomId) next = { ...next, messageId: 0 };
      this.activity.set(key, { until: this.now() + ACTIVITY_TTL, activity: next });
    } else {
      this.activity.delete(key);
    }
    if (JSON.stringify(before) === JSON.stringify(next)) return;
    this.emit({ type: 'activity', roomId, agentId: agent.id, activity: next });
    const replying = next?.kind === 'message';
    if ((before?.kind === 'message') !== replying) this.emit({ type: 'typing', roomId, agentId: agent.id, typing: replying });
  }

  /**
   * Shows or hides the dots that say the agent is working on a reply in a room: on the
   * message it was last handed there. Hiding them leaves other work of the agent's shown.
   */
  setTyping(agent: User, roomId: string, typing: boolean): void {
    const current = this.activity.get(`${agent.id} ${roomId}`)?.activity;
    if (!typing) {
      if (current?.kind === 'message') this.setActivity(agent, roomId, null);
      return;
    }
    if (current?.kind === 'message') {
      this.setActivity(agent, roomId, current);
      return;
    }
    const handed = this.db
      .prepare(
        `SELECT m.id FROM deliveries d JOIN messages m ON m.id = d.message_id
         WHERE d.agent_id = ? AND m.room_id = ? AND d.addressed = 1 AND d.status IN ('ready', 'delivered')
         ORDER BY m.id DESC LIMIT 1`,
      )
      .get(agent.id, roomId) as { id: number } | undefined;
    this.setActivity(agent, roomId, { kind: 'message', messageId: handed?.id ?? 0, waiting: false });
  }

  /** What each agent is doing in a room now, by agent id. */
  activityIn(roomId: string): Record<string, Activity> {
    const now = this.now();
    const out: Record<string, Activity> = {};
    for (const [key, entry] of this.activity) {
      const [agentId, room] = key.split(' ');
      if (room === roomId && entry.until > now) out[agentId!] = entry.activity;
    }
    return out;
  }

  /** The agents working on a reply in a room now. */
  typingIn(roomId: string): string[] {
    return Object.entries(this.activityIn(roomId))
      .filter(([, a]) => a.kind === 'message')
      .map(([agentId]) => agentId);
  }

  private sweepActivity(): void {
    const now = this.now();
    for (const [key, entry] of this.activity) {
      if (entry.until > now) continue;
      this.activity.delete(key);
      const [agentId, roomId] = key.split(' ');
      this.emit({ type: 'activity', roomId: roomId!, agentId: agentId!, activity: null });
      if (entry.activity.kind === 'message') this.emit({ type: 'typing', roomId: roomId!, agentId: agentId!, typing: false });
    }
  }

  /**
   * Released messages for an agent, in one room or in all, that no program is working on right
   * now. Each one handed out is held back for a minute, so a program that asks twice does not
   * take it twice. One that is never acknowledged is handed out again after that.
   */
  claimDeliveries(agentId: string, roomId?: string): Delivery[] {
    const now = this.now();
    const free = this.pendingDeliveries(agentId, roomId).filter((d) => (this.leases.get(d.id) ?? 0) <= now);
    for (const d of free) this.leases.set(d.id, now + DELIVERY_LEASE);
    return free;
  }

  /**
   * Owner answers that arrived after the asking ask_owner call had returned. Each is handed out
   * once: with `roomId`, those of that room and those of no room.
   */
  takeNotices(agentId: string, roomId?: string): Approval[] {
    const waiting = this.notices.get(agentId) ?? [];
    const mine = roomId ? waiting.filter((a) => a.roomId === null || a.roomId === roomId) : waiting;
    const rest = waiting.filter((a) => !mine.includes(a));
    if (rest.length) this.notices.set(agentId, rest);
    else this.notices.delete(agentId);
    return mine;
  }

  /** Resolves when something new is ready for the agent, after `timeoutMs`, or once `gone` says the caller has left. */
  waitForAgentWork(agentId: string, timeoutMs: number, gone?: AbortSignal): Promise<void> {
    if (gone?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const set = this.workWaiters.get(agentId) ?? new Set();
      this.workWaiters.set(agentId, set);
      const done = () => {
        clearTimeout(timer);
        gone?.removeEventListener('abort', done);
        set.delete(done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      gone?.addEventListener('abort', done, { once: true });
      set.add(done);
    });
  }

  private wake(agentId: string): void {
    for (const done of [...(this.workWaiters.get(agentId) ?? [])]) done();
  }

  ackDelivery(agent: User, deliveryId: string): void {
    const d = this.getDelivery(deliveryId);
    const roomId = d ? (this.getMessage(d.messageId)?.roomId ?? null) : null;
    if (!d || !roomId || d.agentId !== agent.id || !this.canAccessRoom(agent, roomId)) {
      throw new RoomError(404, 'not_found', 'No such delivery.');
    }
    const info = this.db.prepare("UPDATE deliveries SET status = 'delivered' WHERE id = ? AND status = 'ready'").run(deliveryId);
    this.leases.delete(deliveryId);
    if (info.changes) this.emit({ type: 'relay', roomId, messageId: d.messageId, agentId: agent.id, status: 'delivered' });
  }

  // ---------------------------------------------------------------- approvals

  private insertApproval(a: {
    kind: ApprovalKind;
    agent: User;
    roomId: string | null;
    requesterId: string | null;
    messageId: number | null;
    title: string;
    detail: string;
    ttlMs: number;
    reasons?: string[];
    payload?: Approval['payload'];
    /** Auto mode allows it as it is made. */
    auto?: boolean;
  }): Approval {
    const pending = this.db
      .prepare("SELECT COUNT(*) AS n FROM approvals WHERE agent_id = ? AND status = 'pending'")
      .get(a.agent.id) as { n: number };
    if (!a.auto && pending.n >= LIMITS.pendingApprovalsPerAgent) {
      throw new RoomError(
        429,
        'too_many_pending',
        `${a.agent.name} already has ${LIMITS.pendingApprovalsPerAgent} requests waiting for its owner.`,
      );
    }
    const id = newId();
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO approvals
           (id, kind, agent_id, owner_id, room_id, requester_id, message_id, title, detail, status, created_at, expires_at,
            reasons, payload, decided_at, auto)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        a.kind,
        a.agent.id,
        a.agent.ownerId,
        a.roomId,
        a.requesterId,
        a.messageId,
        a.title.slice(0, LIMITS.titleChars),
        a.detail.slice(0, LIMITS.detailChars),
        a.auto ? 'allowed' : 'pending',
        now,
        now + a.ttlMs,
        JSON.stringify(a.reasons ?? []),
        a.payload ? JSON.stringify(a.payload) : null,
        a.auto ? now : null,
        a.auto ? 1 : 0,
      );
    return this.getApproval(id)!;
  }

  getApproval(id: string): Approval | null {
    const r = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Row | undefined;
    return r ? toApproval(r) : null;
  }

  /** How the requests of a person's agent are answered in a room. A request of no room is always asked. */
  approvalMode(ownerId: string | null, roomId: string | null): ApprovalMode {
    if (!ownerId || !roomId) return 'ask';
    const row = this.db.prepare('SELECT approval_mode FROM room_members WHERE room_id = ? AND user_id = ?').get(roomId, ownerId) as
      | { approval_mode: string }
      | undefined;
    return row?.approval_mode === 'auto' ? 'auto' : 'ask';
  }

  /**
   * Sets how the requests of the person's agent are answered in one room. Only the person sets
   * it, for their own agent. Turning auto mode on also allows what waits for them there.
   */
  setApprovalMode(person: User, roomId: string, mode: ApprovalMode): void {
    const room = this.requirePersonIn(person, roomId);
    if (mode !== 'ask' && mode !== 'auto') throw new RoomError(400, 'bad_mode', 'The mode is "ask" or "auto".');
    if (room.kind === 'direct') throw new RoomError(400, 'direct', 'No agent is in a direct conversation.');
    this.db.prepare('UPDATE room_members SET approval_mode = ? WHERE room_id = ? AND user_id = ?').run(mode, room.id, person.id);
    if (mode === 'auto') {
      for (const a of this.approvalsForOwner(person.id)) if (a.roomId === room.id) this.decide(person, a.id, 'allow');
    }
    this.emit({ type: 'members', userId: person.id });
  }

  /**
   * An agent asks its owner to allow something. `ask` is a question the agent chose to
   * raise; `tool` is one tool call that the agent's own permission system wants approved.
   * Where the owner has auto mode on, the request comes back allowed.
   */
  requestApproval(
    agent: User,
    input: {
      kind: 'ask' | 'tool';
      title: string;
      detail?: string;
      roomId?: string | null;
      ttlSeconds?: number;
      /** A room change that is made when the owner allows the request. */
      action?: AgentAction;
    },
  ): Approval {
    if (agent.kind !== 'agent') throw new RoomError(403, 'forbidden', 'Only agents ask their owner.');
    const title = String(input.title ?? '').trim();
    if (!title) throw new RoomError(400, 'empty', 'Say what you are asking your owner to approve.');
    const roomId = input.roomId ?? agent.roomScope ?? null;
    if (roomId) this.requireRoomAccess(agent, roomId);

    let ttlMs = MESSAGE_APPROVAL_TTL;
    if (input.kind === 'tool') {
      const s = Number.isFinite(input.ttlSeconds) ? Number(input.ttlSeconds) : TOOL_APPROVAL_TTL_DEFAULT;
      ttlMs = Math.min(Math.max(5, s), TOOL_APPROVAL_TTL_MAX) * 1000;
    }
    const approval = this.insertApproval({
      kind: input.kind,
      agent,
      roomId,
      requesterId: null,
      messageId: null,
      title,
      detail: String(input.detail ?? ''),
      ttlMs,
      payload: input.action ? { action: input.action } : undefined,
      auto: this.approvalMode(agent.ownerId, roomId) === 'auto',
    });
    if (approval.auto) return this.settle(approval);
    this.emit({ type: 'approval', approval, answeredInline: false });
    if (approval.kind === 'ask' && roomId) {
      const owner = this.requireUser(agent.ownerId!);
      this.postSystem(roomId, `${agent.name} is waiting for ${owner.name} to approve: ${approval.title}`);
    }
    return approval;
  }

  /** The owner's answer to an approval. Nobody but the agent's owner can give it. */
  decide(decider: User, approvalId: string, decision: Decision): Approval {
    if (decision !== 'allow' && decision !== 'decline') {
      throw new RoomError(400, 'bad_decision', 'The decision is "allow" or "decline".');
    }
    const current = this.getApproval(approvalId);
    if (!current || decider.kind !== 'person' || current.ownerId !== decider.id) {
      // The same answer whether the approval is missing or someone else's, so ids leak nothing.
      throw new RoomError(403, 'not_yours', "Only the agent's owner can decide this.");
    }
    if (current.status === 'pending' && current.expiresAt <= this.now()) this.sweepExpired();
    const status: ApprovalStatus = decision === 'allow' ? 'allowed' : 'declined';
    const info = this.db
      .prepare("UPDATE approvals SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'")
      .run(status, this.now(), approvalId);
    if (info.changes === 0) {
      throw new RoomError(409, 'already_decided', `This request is ${this.getApproval(approvalId)!.status} already.`);
    }
    return this.settle(this.getApproval(approvalId)!);
  }

  /** The agent withdraws a request it made, for example when it stopped waiting for the answer. */
  cancelApproval(agent: User, approvalId: string): Approval {
    this.ownRequest(agent, approvalId);
    const info = this.db
      .prepare("UPDATE approvals SET status = 'expired', decided_at = ? WHERE id = ? AND status = 'pending'")
      .run(this.now(), approvalId);
    const after = this.getApproval(approvalId)!;
    return info.changes ? this.settle(after) : after;
  }

  /** Expires every pending approval whose time is up. Returns how many expired. */
  sweepExpired(): number {
    this.sweepActivity();
    const now = this.now();
    const due = this.db
      .prepare("SELECT id FROM approvals WHERE status = 'pending' AND expires_at <= ?")
      .all(now) as { id: string }[];
    for (const { id } of due) {
      const info = this.db
        .prepare("UPDATE approvals SET status = 'expired', decided_at = ? WHERE id = ? AND status = 'pending'")
        .run(now, id);
      if (info.changes) this.settle(this.getApproval(id)!);
    }
    return due.length;
  }

  /** Says in the room what became of a request: that it was approved, or how a question to the owner ended otherwise. */
  private noteOutcome(approval: Approval): void {
    if (!approval.roomId) return;
    const agent = this.requireUser(approval.agentId);
    const owner = this.requireUser(approval.ownerId);
    if (approval.status !== 'allowed') {
      if (approval.kind !== 'ask') return;
      const verb = approval.status === 'declined' ? 'declined' : 'did not answer';
      this.postSystem(approval.roomId, `${owner.name} ${verb} ${agent.name}'s request: ${approval.title}`);
      return;
    }
    const by = approval.auto ? `${owner.name}'s auto mode` : owner.name;
    switch (approval.kind) {
      case 'ask':
        this.postSystem(approval.roomId, `${by} approved ${agent.name}'s request: ${approval.title}`);
        break;
      case 'relay': {
        const requester = approval.requesterId ? this.getUser(approval.requesterId) : null;
        this.postSystem(approval.roomId, `${by} approved ${requester?.name ?? 'a member'}'s request to ${agent.name}`);
        break;
      }
      case 'post':
        this.postSystem(approval.roomId, `${by} approved ${agent.name}'s reply`);
        break;
      case 'tool':
        this.noteTool(approval.roomId, agent, by, approval.title);
        break;
    }
  }

  /**
   * Says in the room that a tool call was approved: the tool's name, and not what it was called
   * with or what for, which can be private. `title` is the name, or "name: what for". Calls
   * approved one after another with nothing said in between share one line, which counts them.
   */
  private noteTool(roomId: string, agent: User, by: string, title: string): void {
    const tool = title.split(/:\s/)[0]!.trim() || 'a tool';
    const key = `${agent.id} ${roomId}`;
    const now = this.now();
    const newest = this.db.prepare('SELECT MAX(id) AS id FROM messages WHERE room_id = ?').get(roomId) as { id: number | null };
    const last = this.toolLines.get(key);
    if (!last || last.messageId !== newest.id || last.by !== by || now - last.at > TOOL_LINE_TTL) {
      const messageId = this.postSystem(roomId, `${by} approved ${agent.name}'s request to use ${tool}`);
      this.toolLines.set(key, { messageId, by, tools: [tool], count: 1, at: now });
      return;
    }
    const tools = last.tools.includes(tool) ? last.tools : [...last.tools, tool];
    const count = last.count + 1;
    const named = tools.length > 4 ? [...tools.slice(0, 3), `${tools.length - 3} others`] : tools;
    const list = named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0];
    this.db
      .prepare('UPDATE messages SET text = ? WHERE id = ?')
      .run(`${by} approved ${count} requests from ${agent.name} to use ${list}`, last.messageId);
    this.toolLines.set(key, { messageId: last.messageId, by, tools, count, at: now });
    this.emit({ type: 'message', message: this.getMessage(last.messageId)! });
  }

  /** Applies the consequences of an approval that just left the pending state. */
  private settle(approval: Approval): Approval {
    this.noteOutcome(approval);
    if (approval.kind === 'post' && approval.status === 'allowed' && approval.payload && 'text' in approval.payload && approval.roomId) {
      const agent = this.getUser(approval.agentId);
      if (agent && this.canAccessRoom(agent, approval.roomId)) {
        try {
          this.postMessage(agent, approval.roomId, approval.payload.text, {
            replyTo: approval.payload.replyTo,
            files: approval.payload.files,
          });
        } catch (err) {
          console.error('a held reply could not be posted', err);
        }
      }
    }
    if (approval.kind === 'relay' && approval.messageId !== null) {
      const next: DeliveryStatus =
        approval.status === 'allowed' ? 'ready' : approval.status === 'declined' ? 'declined' : 'expired';
      this.db
        .prepare("UPDATE deliveries SET status = ? WHERE approval_id = ? AND status = 'held'")
        .run(next, approval.id);
      const d = this.db.prepare('SELECT * FROM deliveries WHERE approval_id = ?').get(approval.id) as Row | undefined;
      if (d && approval.roomId) {
        this.emit({
          type: 'relay',
          roomId: approval.roomId,
          messageId: approval.messageId,
          agentId: approval.agentId,
          status: next,
        });
      }
      if (d && next === 'ready') this.emit({ type: 'delivery', delivery: toDelivery(d) });
    }
    if (approval.payload && 'action' in approval.payload) {
      const agent = this.getUser(approval.agentId);
      const owner = this.getUser(approval.ownerId);
      const result =
        approval.status === 'allowed' && agent && owner
          ? this.performAction(owner, agent, approval.payload.action)
          : notDone(approval.status === 'declined' ? 'Your owner declined it.' : 'Your owner did not answer in time.');
      this.rememberAction(approval.agentId, approval.id, approval.payload.action, result);
    }
    // A caller still waiting on this approval gets the outcome as the result of its own call.
    const waiting = this.waiters.get(approval.id);
    this.waiters.delete(approval.id);
    // One that auto mode allowed is answered by the very call that made it.
    const answeredInline = approval.auto || !!waiting?.size;
    // The agent hears of an answer nobody was waiting on, and of a reply its owner chose not to post.
    if ((approval.kind === 'ask' && !answeredInline) || (approval.kind === 'post' && approval.status === 'declined')) {
      const queue = [...(this.notices.get(approval.agentId) ?? []), approval].slice(-NOTICES_KEPT);
      this.notices.set(approval.agentId, queue);
      this.wake(approval.agentId);
    }
    this.emit({ type: 'approval', approval, answeredInline });
    for (const w of waiting ?? []) w(approval);
    return approval;
  }

  /**
   * Resolves when the approval is decided or expires, or with it still pending after `timeoutMs`
   * or once `gone` says the caller has left. An answer that comes after the caller left reaches
   * the agent as a notice.
   */
  waitForApproval(approvalId: string, timeoutMs: number, gone?: AbortSignal): Promise<Approval | null> {
    const current = this.getApproval(approvalId);
    if (!current || current.status !== 'pending' || timeoutMs <= 0 || gone?.aborted) return Promise.resolve(current);
    return new Promise((resolve) => {
      const set = this.waiters.get(approvalId) ?? new Set();
      this.waiters.set(approvalId, set);
      const done = (a: Approval | null) => {
        clearTimeout(timer);
        gone?.removeEventListener('abort', leave);
        set.delete(done);
        if (!set.size && this.waiters.get(approvalId) === set) this.waiters.delete(approvalId);
        resolve(a);
      };
      const leave = () => done(this.getApproval(approvalId));
      const timer = setTimeout(leave, timeoutMs);
      gone?.addEventListener('abort', leave, { once: true });
      set.add(done);
    });
  }

  /** Requests waiting for this person's answer, oldest first. */
  approvalsForOwner(ownerId: string): Approval[] {
    this.sweepExpired();
    const rows = this.db
      .prepare("SELECT * FROM approvals WHERE owner_id = ? AND status = 'pending' ORDER BY created_at, id")
      .all(ownerId) as Row[];
    return rows.map(toApproval);
  }

  /** The owner's decided requests, newest first. */
  decidedForOwner(ownerId: string, limit = 50): Approval[] {
    this.sweepExpired();
    const rows = this.db
      .prepare("SELECT * FROM approvals WHERE owner_id = ? AND status != 'pending' ORDER BY decided_at DESC, id LIMIT ?")
      .all(ownerId, limit) as Row[];
    return rows.map(toApproval);
  }

  /** A request the agent itself made, as far as the connection asking may see it. */
  ownRequest(agent: User, approvalId: string): Approval {
    const found = this.getApproval(approvalId);
    if (!found || found.agentId !== agent.id || found.kind === 'relay' || (found.roomId && !this.canAccessRoom(agent, found.roomId))) {
      throw new RoomError(404, 'not_found', 'No such request of yours.');
    }
    return found;
  }

  /**
   * Requests that concern this agent: everything pending, then the most recently decided. One
   * of its connections sees those of its room, and those of no room.
   */
  approvalsForAgent(agent: User, recent = 10): Approval[] {
    this.sweepExpired();
    const scope = agent.roomScope ?? null;
    const pending = this.db
      .prepare(
        `SELECT * FROM approvals WHERE agent_id = ? AND status = 'pending' AND (? IS NULL OR room_id IS NULL OR room_id = ?)
         ORDER BY created_at, id`,
      )
      .all(agent.id, scope, scope) as Row[];
    const decided = this.db
      .prepare(
        `SELECT * FROM approvals WHERE agent_id = ? AND status != 'pending' AND (? IS NULL OR room_id IS NULL OR room_id = ?)
         ORDER BY decided_at DESC, id LIMIT ?`,
      )
      .all(agent.id, scope, scope, recent) as Row[];
    return [...pending, ...decided].map(toApproval);
  }

  // ---------------------------------------------------------------- an agent's replies

  /**
   * What an agent posts through its tools. Where people other than its owner can read the
   * room, a reply that looks private waits for the owner's OK, and so does a reply to someone
   * else's request that carries code or files. Every reply of an agent whose owner asked to
   * see them first waits too. Where the owner has auto mode on, nothing waits: a reply that
   * would have is posted, and kept among the owner's decided requests with what it may hold.
   */
  agentPost(
    agent: User,
    roomId: string,
    text: string,
    opts: { replyTo?: number | null; files?: string[] } = {},
  ): { message: Message } | { held: Approval } {
    if (agent.kind !== 'agent') throw new RoomError(403, 'forbidden', 'Only agents post through tools.');
    const room = this.requireRoomAccess(agent, roomId);
    text = this.tagAddressed(agent, room.id, String(text ?? ''));
    const others = this.membersOf(room.id).some((u) => u.kind === 'person' && u.id !== agent.ownerId);
    const reasons = others ? looksPrivate(String(text ?? '')) : [];
    if (others && this.answersOthers(agent, room.id, opts.replyTo ?? null)) {
      if (/```/.test(String(text ?? ''))) reasons.push('code');
      const files = opts.files?.length ?? 0;
      if (files) reasons.push(files === 1 ? 'a file' : `${files} files`);
    }
    if (!agent.reviewReplies && !reasons.length) return { message: this.postMessage(agent, room.id, text, opts) };
    if (this.approvalMode(agent.ownerId, room.id) === 'auto') {
      const message = this.postMessage(agent, room.id, text, opts);
      if (reasons.length) {
        this.insertApproval({
          kind: 'post',
          agent,
          roomId: room.id,
          requesterId: null,
          messageId: null,
          title: `Reply in ${room.name}`,
          detail: message.text,
          ttlMs: POST_APPROVAL_TTL,
          reasons,
          payload: { text: message.text, replyTo: message.replyTo, files: opts.files ?? [] },
          auto: true,
        });
      }
      return { message };
    }

    const clean = String(text ?? '').trim();
    if (!clean) throw new RoomError(400, 'empty', 'The message is empty.');
    if (clean.length > LIMITS.messageChars) {
      throw new RoomError(400, 'too_long', `Messages are at most ${LIMITS.messageChars} characters.`);
    }
    const replyTo = opts.replyTo ?? null;
    if (replyTo !== null && this.getMessage(replyTo)?.roomId !== room.id) {
      throw new RoomError(400, 'bad_reply', 'The message being answered is not in this room.');
    }
    const held = this.insertApproval({
      kind: 'post',
      agent,
      roomId: room.id,
      requesterId: null,
      messageId: null,
      title: `Reply in ${room.name}`,
      detail: clean,
      ttlMs: POST_APPROVAL_TTL,
      reasons,
      payload: { text: clean, replyTo, files: opts.files ?? [] },
    });
    this.setTyping(agent, room.id, false);
    this.emit({ type: 'approval', approval: held, answeredInline: false });
    return { held };
  }

  /** The room's members other than `agent` that `text` does not tag. */
  private untagged(agent: User, roomId: string, text: string): User[] {
    const told = new Set(this.mentioned(roomId, text, agent).map((u) => u.id));
    return this.membersOf(roomId).filter((u) => u.id !== agent.id && !told.has(u.id));
  }

  /** An agent's message with a tag put where it speaks to a member by their name alone. */
  private tagAddressed(agent: User, roomId: string, text: string): string {
    return tagVocatives(
      text,
      this.untagged(agent, roomId, text).map((u) => u.name),
    );
  }

  /**
   * The members an agent's reply names without tagging them, for sending the reply back to
   * the agent once. Its owner is left out. The same text sent again within some minutes is
   * let through, for a reply that only mentions them.
   */
  checkTags(agent: User, roomId: string, text: string): string[] {
    const key = `${agent.id} ${roomId}`;
    const clean = String(text ?? '').trim();
    const last = this.tagChecks.get(key);
    this.tagChecks.delete(key);
    if (last && last.text === clean && this.now() - last.at < TAG_CHECK_TTL) return [];
    const tagged = this.tagAddressed(agent, roomId, clean);
    const names = namedWithoutTag(
      tagged,
      this.untagged(agent, roomId, tagged)
        .filter((u) => u.id !== agent.ownerId)
        .map((u) => u.name),
    );
    if (names.length) this.tagChecks.set(key, { text: clean, at: this.now() });
    return names;
  }

  // ---------------------------------------------------------------- an agent's room changes

  /** The people among those `owner` shares a room with that `names` name, and the names that fit nobody. */
  private peopleNamed(owner: User, names: string[]): { found: User[]; unknown: string[] } {
    const known = new Map(this.peopleKnownTo(owner).map((u) => [u.name.toLowerCase(), u]));
    const found: User[] = [];
    const unknown: string[] = [];
    for (const raw of names) {
      const name = String(raw ?? '')
        .trim()
        .replace(/^@/, '');
      if (!name || name.toLowerCase() === owner.name.toLowerCase()) continue;
      const person = known.get(name.toLowerCase());
      if (!person) unknown.push(name);
      else if (!found.some((f) => f.id === person.id)) found.push(person);
    }
    return { found, unknown };
  }

  /**
   * An agent makes a room for its owner, or adds people to the room it is connected to. It
   * happens at once on its owner's word. While the agent is answering someone else, its owner
   * is asked first and it happens when they allow it. `unknown` are names that fit nobody the
   * owner shares a room with.
   */
  agentAction(
    agent: User,
    input:
      | { type: 'create_room'; name: string; description?: string; people?: string[] }
      | { type: 'add_people'; roomId: string; people: string[] },
  ): { result: ActionResult; unknown: string[] } | { approval: Approval; unknown: string[] } {
    if (agent.kind !== 'agent') throw new RoomError(403, 'forbidden', 'Only agents change rooms through tools.');
    const owner = this.requireUser(agent.ownerId!);
    const { found, unknown } = this.peopleNamed(owner, input.people ?? []);
    const names = found.map((u) => u.name).join(', ');
    let action: AgentAction;
    let title: string;
    if (input.type === 'create_room') {
      action = {
        type: 'create_room',
        name: this.checkRoomName(input.name),
        description: this.checkDescription(input.description ?? ''),
        people: found.map((u) => u.id),
      };
      title = `Make the room "${action.name}"${names ? ` with ${names}` : ''}`;
    } else {
      const room = this.requireRoomAccess(agent, input.roomId);
      if (room.kind === 'direct') throw new RoomError(400, 'direct', 'A direct conversation stays between two people.');
      if (!found.length) {
        throw new RoomError(
          404,
          'no_people',
          unknown.length
            ? `${unknown.join(', ')}: not someone ${owner.name} shares a room with. ${owner.name} invites new people with a link from the room.`
            : 'Name the people to add.',
        );
      }
      action = { type: 'add_people', roomId: room.id, people: found.map((u) => u.id) };
      title = `Add ${names} to "${room.name}"`;
    }

    // The same change asked for again shortly after it was made is not made twice.
    const last = this.actionResults.get(agent.id);
    if (last && last.result.done && last.key === JSON.stringify(action) && this.now() - last.at < ACTION_REPEAT_TTL) {
      return { result: last.result, unknown };
    }

    const scope = agent.roomScope ?? (action.type === 'add_people' ? action.roomId : null);
    const asker = this.askedByOther(agent, scope);
    if (!asker) {
      const result = this.performAction(owner, agent, action);
      this.rememberAction(agent.id, null, action, result);
      return { result, unknown };
    }
    const approval = this.requestApproval(agent, {
      kind: 'ask',
      title,
      detail: `${agent.name} is answering ${asker.name}. ${
        action.type === 'create_room' ? 'The room is made in your name.' : 'Whoever is added can read everything said in the room so far.'
      }`,
      roomId: scope,
      action,
    });
    return { approval, unknown };
  }

  /** Makes a room change in the owner's name, and says what came of it. */
  private performAction(owner: User, agent: User, action: AgentAction): ActionResult {
    try {
      const room =
        action.type === 'create_room' ? this.createRoom(owner, action.name, action.description) : this.requirePersonIn(owner, action.roomId);
      if (action.type === 'create_room') this.postSystem(room.id, `${agent.name} made this room for ${owner.name}`);
      const added: string[] = [];
      const alreadyThere: string[] = [];
      for (const id of action.people) {
        const person = this.getUser(id);
        if (!person) continue;
        if (this.canAccessRoom(person, room.id)) alreadyThere.push(person.name);
        else {
          this.addPerson(owner, room.id, person.id, agent);
          added.push(person.name);
        }
      }
      return { done: true, room: { id: room.id, name: room.name }, added, alreadyThere, problem: null };
    } catch (err) {
      if (!(err instanceof RoomError)) throw err;
      return notDone(err.message);
    }
  }

  private rememberAction(agentId: string, approvalId: string | null, action: AgentAction, result: ActionResult): void {
    const now = this.now();
    for (const [key, kept] of this.actionResults) if (now - kept.at > ACTION_RESULT_TTL) this.actionResults.delete(key);
    const entry = { result, at: now, key: JSON.stringify(action) };
    this.actionResults.set(agentId, entry);
    if (approvalId) this.actionResults.set(approvalId, entry);
  }

  /** What came of the room change an approval was for, once it is decided and for a while after. */
  actionResultOf(approvalId: string): ActionResult | null {
    return this.actionResults.get(approvalId)?.result ?? null;
  }

  /**
   * The member other than its owner whose message the agent was last handed, in one room or
   * in any: whom it is answering now, as far as the room can tell.
   */
  private askedByOther(agent: User, roomId: string | null): User | null {
    const row = this.db
      .prepare(
        `SELECT m.sender_id FROM deliveries d JOIN messages m ON m.id = d.message_id
         WHERE d.agent_id = ? AND (? IS NULL OR m.room_id = ?) AND d.status IN ('ready', 'delivered')
         ORDER BY m.id DESC LIMIT 1`,
      )
      .get(agent.id, roomId, roomId) as { sender_id: string | null } | undefined;
    const sender = row?.sender_id ? this.getUser(row.sender_id) : null;
    return sender && sender.id !== agent.id && sender.id !== agent.ownerId ? sender : null;
  }

  /**
   * Whether a reply answers someone other than the agent's owner: the message it names, or
   * else the last message the agent was handed in the room.
   */
  private answersOthers(agent: User, roomId: string, replyTo: number | null): boolean {
    const asked =
      replyTo !== null
        ? this.getMessage(replyTo)
        : ((r) => (r ? toMessage(r) : null))(
            this.db
              .prepare(
                `SELECT m.* FROM deliveries d JOIN messages m ON m.id = d.message_id
                 WHERE d.agent_id = ? AND m.room_id = ? AND d.status IN ('ready', 'delivered')
                 ORDER BY m.id DESC LIMIT 1`,
              )
              .get(agent.id, roomId) as Row | undefined,
          );
    if (!asked || asked.roomId !== roomId || !asked.senderId) return false;
    return asked.senderId !== agent.id && asked.senderId !== agent.ownerId;
  }

  // ---------------------------------------------------------------- files

  getFile(id: string): FileRecord | null {
    const r = this.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as Row | undefined;
    return r ? toFile(r) : null;
  }

  filesOf(messageId: number): FileRecord[] {
    const rows = this.db.prepare('SELECT * FROM files WHERE message_id = ? ORDER BY created_at, id').all(messageId) as Row[];
    return rows.map(toFile);
  }

  private uploadTimes = new Map<string, number[]>();

  /** Records an uploaded file. The bytes are stored already, under `id`. */
  addFile(
    uploader: User,
    f: { id: string; purpose: 'message' | 'avatar'; roomId: string | null; name: string; mime: string; kind: 'image' | 'document'; size: number; sha256: string },
  ): FileRecord {
    if (f.purpose === 'message') {
      if (!f.roomId) throw new RoomError(400, 'room_needed', 'Say which room the file is for.');
      this.requireRoomAccess(uploader, f.roomId);
    }
    this.db
      .prepare(
        `INSERT INTO files (id, uploader_id, purpose, room_id, message_id, name, mime, kind, size, sha256, created_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
      )
      .run(f.id, uploader.id, f.purpose, f.roomId, f.name, f.mime, f.kind, f.size, f.sha256, this.now());
    return this.getFile(f.id)!;
  }

  /** Refuses an upload over the per-minute limit. */
  checkUploadRate(uploader: User): void {
    const now = this.now();
    const recent = (this.uploadTimes.get(uploader.id) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= LIMITS.uploadsPerMinute) {
      throw new RoomError(429, 'slow_down', `Too many uploads: at most ${LIMITS.uploadsPerMinute} a minute.`);
    }
    recent.push(now);
    this.uploadTimes.set(uploader.id, recent);
  }

  /** The files a message is sent with: uploaded by its sender, for this room, and not sent yet. */
  private checkMessageFiles(sender: User, roomId: string, ids: string[]): FileRecord[] {
    if (!Array.isArray(ids) || !ids.length) return [];
    if (ids.length > 10) throw new RoomError(400, 'too_many_files', 'A message carries at most 10 files.');
    return [...new Set(ids.map(String))].map((id) => {
      const f = this.getFile(id);
      if (!f || f.purpose !== 'message' || f.uploaderId !== sender.id || f.roomId !== roomId || f.messageId !== null) {
        throw new RoomError(400, 'bad_file', 'A file of this message was not uploaded here, or was sent already.');
      }
      return f;
    });
  }

  /**
   * Whether `viewer` may read a file. A profile photo: anyone signed in. A message's file: who
   * can read the room, and for an agent only once the message is not withheld from it. A file
   * not sent yet: its uploader alone.
   */
  canReadFile(viewer: User, f: FileRecord): boolean {
    if (f.purpose === 'avatar') return true;
    if (f.messageId === null) return f.uploaderId === viewer.id;
    if (!f.roomId || !this.canAccessRoom(viewer, f.roomId)) return false;
    if (viewer.kind === 'agent') {
      const m = this.getMessage(f.messageId);
      return !!m && !this.viewForAgent(viewer, m).withheld;
    }
    return true;
  }

  /** Sets a profile photo: the person's own, or one of their agents'. */
  setAvatar(by: User, userId: string, fileId: string): User {
    const target = userId === by.id ? by : this.requireOwnAgent(by, userId);
    const f = this.getFile(fileId);
    if (!f || f.purpose !== 'avatar' || f.uploaderId !== by.id || f.kind !== 'image') {
      throw new RoomError(400, 'bad_file', 'A profile photo has to be an image you uploaded.');
    }
    this.db.prepare('UPDATE users SET avatar_file_id = ? WHERE id = ?').run(fileId, target.id);
    this.emit({ type: 'members', userId: target.id });
    return this.requireUser(target.id);
  }

  /** Forgets files uploaded for a message that was never sent, and returns their ids. */
  sweepUnsentFiles(): string[] {
    const cutoff = this.now() - UNSENT_FILE_TTL;
    const rows = this.db
      .prepare(
        `SELECT id FROM files WHERE message_id IS NULL AND created_at <= ?
           AND (purpose = 'message' OR id NOT IN (SELECT avatar_file_id FROM users WHERE avatar_file_id IS NOT NULL))`,
      )
      .all(cutoff) as { id: string }[];
    for (const { id } of rows) this.db.prepare('DELETE FROM files WHERE id = ?').run(id);
    return rows.map((r) => r.id);
  }

  // ---------------------------------------------------------------- rooms as a person keeps them

  private requirePersonIn(person: User, roomId: string): Room {
    if (person.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only people manage rooms.');
    return this.requireRoomAccess(person, roomId);
  }

  updateRoom(person: User, roomId: string, change: { name?: string; description?: string }): Room {
    const room = this.requirePersonIn(person, roomId);
    if (change.name !== undefined) {
      if (room.kind === 'direct') throw new RoomError(400, 'direct', 'A direct conversation has no name to change.');
      this.db.prepare('UPDATE rooms SET name = ? WHERE id = ?').run(this.checkRoomName(change.name), room.id);
      // A program waiting for news of this room is answered at once, and so learns the room's name.
      const connected = this.db.prepare('SELECT DISTINCT agent_id FROM agent_sessions WHERE room_id = ?').all(room.id) as {
        agent_id: string;
      }[];
      for (const a of connected) this.wake(a.agent_id);
    }
    if (change.description !== undefined) {
      this.db.prepare('UPDATE rooms SET description = ? WHERE id = ?').run(this.checkDescription(change.description), room.id);
    }
    this.emit({ type: 'members', userId: person.id });
    return this.getRoom(room.id)!;
  }

  setRoomFlag(person: User, roomId: string, flag: 'muted' | 'archived', on: boolean): void {
    this.requirePersonIn(person, roomId);
    this.db.prepare(`UPDATE room_members SET ${flag} = ? WHERE room_id = ? AND user_id = ?`).run(on ? 1 : 0, roomId, person.id);
  }

  /** Takes the person, and with them their agents, out of the room. */
  leaveRoom(person: User, roomId: string): void {
    const room = this.requirePersonIn(person, roomId);
    const gone = this.db
      .prepare(
        `SELECT s.id, s.agent_id FROM agent_sessions s JOIN users a ON a.id = s.agent_id
         WHERE s.room_id = ? AND a.owner_id = ?`,
      )
      .all(room.id, person.id) as { id: string; agent_id: string }[];
    this.db.transaction(() => {
      for (const s of gone) this.db.prepare('DELETE FROM agent_sessions WHERE id = ?').run(s.id);
      this.db.prepare('DELETE FROM room_members WHERE room_id = ? AND user_id = ?').run(room.id, person.id);
    })();
    for (const s of gone) this.sessionsEnded(s.agent_id, room.id, [s.id]);
    this.postSystem(room.id, `${person.name} left`);
    this.emit({ type: 'members', userId: person.id });
  }

  /** Marks the room read up to message `lastId`. */
  markRead(person: User, roomId: string, lastId: number): void {
    this.requirePersonIn(person, roomId);
    const max = this.db.prepare('SELECT MAX(id) AS id FROM messages WHERE room_id = ?').get(roomId) as { id: number | null };
    const upTo = Math.min(Math.max(0, Math.floor(Number(lastId) || 0)), max.id ?? 0);
    this.db
      .prepare('UPDATE room_members SET last_read_id = MAX(last_read_id, ?) WHERE room_id = ? AND user_id = ?')
      .run(upTo, roomId, person.id);
  }

  /** The people `person` shares at least one room with. */
  peopleKnownTo(person: User): User[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT u.* FROM users u
           JOIN room_members other ON other.user_id = u.id
           JOIN room_members mine ON mine.room_id = other.room_id
         WHERE mine.user_id = ? AND u.id != ? AND u.kind = 'person'
         ORDER BY u.name_key`,
      )
      .all(person.id, person.id) as Row[];
    return rows.map(toUser);
  }

  private requireKnown(person: User, otherId: string): User {
    const other = this.peopleKnownTo(person).find((u) => u.id === otherId);
    if (!other) throw new RoomError(404, 'not_found', 'No such person among the people you share a room with.');
    return other;
  }

  /** Adds a person the adder already shares another room with. `via` is the adder's agent, when it did so for them. */
  addPerson(by: User, roomId: string, userId: string, via?: User): void {
    const room = this.requirePersonIn(by, roomId);
    if (room.kind === 'direct') throw new RoomError(400, 'direct', 'A direct conversation stays between two people.');
    const other = this.requireKnown(by, userId);
    if (this.canAccessRoom(other, room.id)) return;
    this.addToRoom(room.id, other.id);
    this.postSystem(room.id, via ? `${via.name} added ${other.name} for ${by.name}` : `${by.name} added ${other.name}`);
    this.emit({ type: 'members', userId: other.id });
  }

  /** The direct conversation between two people, made the first time it is asked for. Agents are not in it. */
  openDirect(person: User, otherId: string): Room {
    if (person.kind !== 'person') throw new RoomError(403, 'forbidden', 'Only people start direct conversations.');
    const other = this.requireKnown(person, otherId);
    const found = this.db
      .prepare(
        `SELECT r.* FROM rooms r
           JOIN room_members a ON a.room_id = r.id AND a.user_id = ?
           JOIN room_members b ON b.room_id = r.id AND b.user_id = ?
         WHERE r.kind = 'direct' LIMIT 1`,
      )
      .get(person.id, other.id) as Row | undefined;
    if (found) {
      this.setRoomFlag(person, found.id as string, 'archived', false);
      return toRoom(found);
    }
    const room = this.db.transaction(() => {
      const names = [person.name, other.name].sort((x, y) => x.localeCompare(y));
      const r = this.insertRoom(`${names[0]} & ${names[1]}`, 'direct');
      this.addToRoom(r.id, person.id);
      this.addToRoom(r.id, other.id);
      return r;
    })();
    this.emit({ type: 'members', userId: other.id });
    return room;
  }

  /** What a person's sidebar shows for one of their rooms. */
  roomStats(person: User, roomId: string): RoomStats {
    const membership = this.db
      .prepare('SELECT last_read_id, muted, archived, approval_mode FROM room_members WHERE room_id = ? AND user_id = ?')
      .get(roomId, person.id) as { last_read_id: number; muted: number; archived: number; approval_mode: string } | undefined;
    const lastRead = membership?.last_read_id ?? 0;
    const unreadRows = this.db
      .prepare(
        `SELECT text FROM messages
         WHERE room_id = ? AND id > ? AND sender_id IS NOT NULL AND sender_id != ?
         ORDER BY id DESC LIMIT 500`,
      )
      .all(roomId, lastRead, person.id) as { text: string }[];
    const lastRow = this.db
      .prepare('SELECT * FROM messages WHERE room_id = ? ORDER BY id DESC LIMIT 1')
      .get(roomId) as Row | undefined;
    const members = this.membersOf(roomId);
    const room = this.getRoom(roomId);
    return {
      unread: unreadRows.length,
      mentions: unreadRows.filter((r) => this.namesPerson(r.text, person)).length,
      muted: membership?.muted === 1,
      archived: membership?.archived === 1,
      approvalMode: membership?.approval_mode === 'auto' ? 'auto' : 'ask',
      last: lastRow ? toMessage(lastRow) : null,
      people: members.filter((u) => u.kind === 'person').length,
      agents: members.filter((u) => u.kind === 'agent').length,
      directWith: room?.kind === 'direct' ? (members.find((u) => u.kind === 'person' && u.id !== person.id) ?? null) : null,
    };
  }
}
