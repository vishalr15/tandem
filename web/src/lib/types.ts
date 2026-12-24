// The JSON shapes the room server sends to a signed-in person (see src/server/views.ts).

export type UserKind = "person" | "agent"

/** Where an agent runs: the coding tool its owner picked for it. */
export type Client = "claude" | "antigravity" | "other" | null

export interface UserView {
  id: string
  name: string
  kind: UserKind
  ownerId: string | null
  ownerName: string | null
  avatarUrl: string | null
  description: string
}

export interface Member extends UserView {
  online: boolean
  client: Client
}

export interface FileView {
  id: string
  name: string
  mime: string
  size: number
  kind: "image" | "document"
  /** Where the file is served: /files/<id>/<name>. */
  url: string
}

export interface RoomRef {
  id: string
  name: string
}

export type RelayStatus =
  "held" | "ready" | "delivered" | "declined" | "expired"

export interface Relay {
  agentId: string
  agentName: string
  ownerName: string
  status: RelayStatus
  /** False for a message its sender wrote to nobody in particular, which the agent may leave unanswered. */
  addressed: boolean
  /** True when the agent's owner clicked Allow before it was handed over. */
  approved: boolean
  /** Handed over without a tag, as a likely follow-up to that agent's last message to the writer. */
  followUp?: boolean
}

/** The message a reply answers, as the reply shows it above itself. */
export interface ReplyPreview {
  id: number
  senderName: string
  senderKind: UserKind | "system"
  text: string
  /** How many files the quoted message carries. */
  files: number
}

export interface MessageView {
  id: number
  roomId: string
  sender: UserView | null
  text: string
  createdAt: number
  replyTo: ReplyPreview | null
  relays: Relay[]
  attachments: FileView[]
}

/** How an agent's requests in a room are answered: by its owner each time, or allowed as they are made. */
export type ApprovalMode = "ask" | "auto"

export interface RoomSummary {
  id: string
  name: string
  kind: "room" | "direct"
  description: string
  unread: number
  /** Unread messages that name the person or one of their agents. */
  mentions: number
  muted: boolean
  archived: boolean
  /** How the requests of the reader's own agent are answered here. */
  approvalMode: ApprovalMode
  lastMessage: {
    senderName: string | null
    text: string
    createdAt: number
  } | null
  people: number
  agents: number
  /** For a direct conversation: the other person. */
  directWith: UserView | null
}

/** What an owner is told about a program of their agent's that is older than the newest. */
export interface UpdateNeeded {
  program: "claude-plugin" | "antigravity-bridge"
  /** The version it runs, or null for a program from before it reported one. */
  from: string | null
  to: string
  /** True when the program fetches the new version itself once its owner says so. */
  selfUpdate: boolean
  /** The connection it speaks through and that connection's room, or null when none is connected now. */
  sessionId: string | null
  roomId: string | null
  /** The name its connection has or had: a project folder for Claude, a computer for the bridge. */
  label: string | null
}

/** One connection of an agent: the program that speaks as it in one room. */
export interface SessionView {
  id: string
  roomId: string
  label: string
  createdAt: number
  lastSeenAt: number | null
  online: boolean
  /** The program that speaks through it and its version, once the program has said. */
  program?: string | null
  version?: string | null
  /** Set when that program is older than the newest. */
  update?: UpdateNeeded | null
}

export interface AgentView extends UserView {
  online: boolean
  client: Client
  /** Every reply the agent posts waits for its owner's OK first. */
  reviewReplies: boolean
  /** Rooms it was disconnected from for being idle and is not connected to again, with when. */
  idleRooms: Record<string, number>
  /** Its connections: one program for each room it is connected to. */
  sessions: SessionView[]
  /** Its programs that are older than the newest, connected now or not. */
  updates: UpdateNeeded[]
}

export type ApprovalKind = "relay" | "ask" | "tool" | "post"
export type ApprovalStatus = "pending" | "allowed" | "declined" | "expired"

export interface ApprovalView {
  id: string
  kind: ApprovalKind
  status: ApprovalStatus
  agent: { id: string; name: string; avatarUrl: string | null } | null
  requester: UserView | null
  room: RoomRef | null
  title: string
  detail: string
  /** For a held reply (kind "post"): what in it may be private, such as "a token" or "an email address". */
  reasons: string[]
  attachments: FileView[]
  createdAt: number
  expiresAt: number
  decidedAt: number | null
  /** Auto mode allowed it, with nobody asked. */
  auto?: boolean
}

/**
 * What an agent is doing in a room: working on one of the room's messages, or busy with other
 * work on its owner's computer. `waiting` is true while its program waits for its owner there.
 */
export type ActivityView =
  | { kind: "message"; waiting: boolean; messageId: number | null; from: string | null; text: string }
  | { kind: "busy"; waiting: boolean }

export interface Identity {
  provider: string
  label: string
}

export interface MeResponse {
  me: UserView & { onboarded: boolean }
  rooms: RoomSummary[]
  agents: AgentView[]
  /** The approvals waiting for this person. */
  approvals: ApprovalView[]
  identities: Identity[]
  /** Hours without activity before a room's connection to an agent is ended. 0: never. */
  agentIdleHours?: number
  /** Where the Claude plugin is installed from, when the room's owner has named it. */
  pluginMarketplace?: string | null
  /** The newest version of each program that connects an agent, by the program's name. */
  latest?: Record<string, string | null>
}

export interface RoomResponse {
  room: RoomSummary
  members: Member[]
  /** What each agent is doing in the room now, by agent id. */
  activity?: Record<string, ActivityView>
}

export interface InvitePeek {
  kind: "setup" | "person" | "device"
  roomName: string | null
  userName: string | null
}

export type ServerEvent =
  | { type: "hello"; user: UserView }
  | { type: "message"; message: MessageView }
  | { type: "relay"; messageId: number; agentId: string; status: RelayStatus }
  | { type: "approval"; approval: ApprovalView }
  | { type: "presence"; userId: string; online: boolean; roomId?: string; sessionId?: string }
  | { type: "members" }
  | { type: "typing"; roomId: string; agentId: string; typing: boolean }
  | { type: "activity"; roomId: string; agentId: string; activity: ActivityView | null }
  | { type: "pong" }
