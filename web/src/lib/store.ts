import { useSyncExternalStore } from "react"

import { addressOf, placeOf } from "@/lib/address"
import { api, ApiError, upload } from "@/lib/api"
import { AUTH_NOTES } from "@/lib/format"
import { joinPage, keepCounts, keepRequests } from "@/lib/live"
import type {
  ActivityView,
  AgentView,
  ApprovalMode,
  ApprovalStatus,
  ApprovalView,
  Client,
  FileView,
  Identity,
  Member,
  MeResponse,
  MessageView,
  RoomResponse,
  RoomSummary,
  ServerEvent,
  UserView,
} from "@/lib/types"

const PAGE = 50
const ROOM_KEY = "ar_room"
const NOTIFY_KEY = "ar_notify"
const BANNER_KEY = "ar_rule_note_dismissed"
/** Where the reader was when they left for a sign-in provider, for this tab only. */
const RETURN_KEY = "ar_return"

const NOT_A_MEMBER = "You are not in that room. Ask one of its members to add you."

/** What the main column shows. */
export type View =
  | { kind: "room" }
  | { kind: "approvals" }
  | { kind: "settings" }
  | { kind: "archived" }

export type Me = UserView & { onboarded: boolean }

export interface RoomState {
  /** Where the app stands: still loading, signed out, or in. */
  phase: "loading" | "signedOut" | "ready" | "failed"
  /** A line to show once, such as the outcome of a provider sign-in. */
  note: string
  /** Why the last provider sign-in came back without signing in, as the server's code, such as "not_allowed". */
  authRefusal: string
  /** Only accounts the room's owner listed may make a new account by signing in. */
  signInRestricted: boolean
  failure: string
  providers: string[]
  me: Me | null
  rooms: RoomSummary[]
  agents: AgentView[]
  /** Hours without activity before a room's connection to an agent is ended. 0: never. */
  agentIdleHours: number
  /** Where the Claude plugin is installed from, when the room's owner has named it. */
  pluginMarketplace: string | null
  /** The newest version of each program that connects an agent, by the program's name. */
  latest: Record<string, string | null>
  /** The approvals waiting for the signed-in person. */
  approvals: ApprovalView[]
  /**
   * Requests that stopped waiting without an answer given on this page: they ran out of time,
   * their agent took them back, or they were answered somewhere else. Kept until dismissed.
   */
  ended: ApprovalView[]
  identities: Identity[]
  view: View
  roomId: string | null
  room: RoomSummary | null
  members: Member[]
  messages: MessageView[]
  hasOlder: boolean
  connected: boolean
  /** Counts messages added at the end, so the list knows when to follow them. */
  arrivals: number
  /** True when the newest arrival is the signed-in person's own message. */
  lastArrivalMine: boolean
  /** What each agent is doing in the open room, by agent id. */
  activity: Record<string, ActivityView>
  /** Agents seen in any room this session, kept for the "agents online" list. */
  knownAgents: Member[]
  notificationsOn: boolean
  /** The person turned notifications on or off at least once, so the left panel stops offering them. */
  notificationsDecided: boolean
  bannerDismissed: boolean
  /** The message the next one from the message box will answer. */
  replyingTo: MessageView | null
  /** The room whose messages and members are being fetched after a switch to it, by id. */
  loadingRoom: string | null
}

const initial: RoomState = {
  phase: "loading",
  note: "",
  authRefusal: "",
  signInRestricted: false,
  failure: "",
  providers: [],
  me: null,
  rooms: [],
  agents: [],
  agentIdleHours: 0,
  pluginMarketplace: null,
  latest: {},
  approvals: [],
  ended: [],
  identities: [],
  view: { kind: "room" },
  roomId: null,
  room: null,
  members: [],
  messages: [],
  hasOlder: false,
  connected: false,
  arrivals: 0,
  lastArrivalMine: false,
  activity: {},
  knownAgents: [],
  notificationsOn: false,
  notificationsDecided: false,
  bannerDismissed: false,
  replyingTo: null,
  loadingRoom: null,
}

/** How many requests that ended by themselves stay in view. */
const ENDED_KEPT = 5

/** How often the page checks that its live connection still answers, and how long an answer may take. */
const CHECK_EVERY_MS = 25_000
const ANSWER_WITHIN_MS = 10_000
/** The same while the connection opens, and when the reader comes back to the page and is waiting to see it. */
const OPEN_WITHIN_MS = 20_000
const ANSWER_ON_RETURN_MS = 4000
/** A page out of view for longer than this reads its state again when it comes back into view. */
const AWAY_MS = 5000

const MENTION = /@([A-Za-z0-9][A-Za-z0-9_-]{1,29})/g

/** Whether a message names one of `names` (lower case) with an @. */
function mentionsAny(text: string, names: Set<string>): boolean {
  for (const m of text.matchAll(MENTION)) {
    const before = m.index > 0 ? text[m.index - 1]! : ""
    if (/[A-Za-z0-9_@-]/.test(before)) continue
    const name = m[1]!.toLowerCase()
    if (names.has(name) || name === "everyone") return true
  }
  return false
}

function preview(m: MessageView): string {
  if (m.text.trim()) return m.text.replace(/\s+/g, " ").slice(0, 140)
  const n = m.attachments.length
  if (!n) return ""
  return n === 1 ? `Sent ${m.attachments[0]!.name}` : `Sent ${n} files`
}

/** Fills in fields an older server leaves out, so the screens can rely on them. */
function normalise(m: MessageView): MessageView {
  return {
    ...m,
    relays: m.relays ?? [],
    attachments: m.attachments ?? [],
    replyTo: m.replyTo ? { ...m.replyTo, files: m.replyTo.files ?? 0 } : null,
  }
}

function normaliseRoom(r: RoomSummary): RoomSummary {
  return {
    ...r,
    kind: r.kind ?? "room",
    description: r.description ?? "",
    unread: r.unread ?? 0,
    mentions: r.mentions ?? 0,
    muted: r.muted ?? false,
    archived: r.archived ?? false,
    approvalMode: r.approvalMode ?? "ask",
    lastMessage: r.lastMessage ?? null,
    people: r.people ?? 0,
    agents: r.agents ?? 0,
    directWith: r.directWith ?? null,
  }
}

/**
 * Everything the screens show, kept outside React so the WebSocket has one owner.
 * Screens read it with `useRoom()` and change it through the methods here.
 */
class RoomStore {
  private state: RoomState = initial
  private listeners = new Set<() => void>()
  private socket: WebSocket | null = null
  private retryMs = 1000
  private mentionListeners = new Set<(name: string) => void>()
  private readSent = new Map<string, number>()
  private readPosted = new Map<string, number>()
  /** Up to where the server has confirmed each room as read. */
  private readKnown = new Map<string, number>()
  private readTimer: ReturnType<typeof setTimeout> | null = null
  /** Runs out when the live connection should have said something by now. */
  private answerTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private isWatching = false
  /** For each reading of the person's state under way: the requests heard of live since it began. */
  private hearing = new Set<Map<string, ApprovalView>>()
  /** When the page went out of view, while it is. */
  private hiddenAt = 0

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = () => this.state

  private set(patch: Partial<RoomState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  /** Takes the room a provider join left as ?room=<code>, and makes the address that room's. */
  private takeJoinedRoom(): void {
    const params = new URLSearchParams(location.search)
    const roomId = params.get("room")
    if (!roomId) return
    params.delete("room")
    const rest = params.toString()
    history.replaceState(null, "", addressOf({ kind: "room", roomId }) + (rest ? `?${rest}` : ""))
  }

  /** Reads ?auth=<code> left by a provider sign-in, once, and takes it out of the address. */
  private takeAuthCode(): string {
    const code = new URLSearchParams(location.search).get("auth")
    if (!code) return ""
    history.replaceState(null, "", location.pathname + location.hash)
    return code
  }

  /** Notes where the reader is before they leave for a sign-in provider, which sends them back to the front. */
  rememberPlace(): void {
    const path = location.pathname
    if (path !== "/" && placeOf(path)) sessionStorage.setItem(RETURN_KEY, path)
    else sessionStorage.removeItem(RETURN_KEY)
  }

  /** Puts the address noted by `rememberPlace` back, once, unless the reader came to somewhere else. */
  private returnToPlace(): void {
    const path = sessionStorage.getItem(RETURN_KEY)
    sessionStorage.removeItem(RETURN_KEY)
    if (path && placeOf(path) && location.pathname === "/") history.replaceState(null, "", path)
  }

  /** Makes the address name what is on the screen: as a new step for Back, or in place of the current one. */
  private showAddress(how: "push" | "replace"): void {
    const { view, roomId } = this.state
    const address = addressOf(view.kind === "room" ? { kind: "room", roomId } : view)
    if (location.pathname === address) return
    if (how === "push") history.pushState(null, "", address)
    else history.replaceState(null, "", address)
  }

  /** Goes where the address leads, after Back or Forward changed it. */
  private followAddress = () => {
    if (this.state.phase !== "ready") return
    const place = placeOf(location.pathname)
    if (!place) return
    if (place.kind !== "room") {
      this.openView(place)
      return
    }
    const { roomId } = place
    if (roomId && this.state.rooms.some((r) => r.id === roomId)) {
      void this.openRoom(roomId).catch(() => {})
      return
    }
    // The front of the app, or a room the reader has left since: they see the room they had open.
    this.set({ view: { kind: "room" }, ...(roomId ? { note: NOT_A_MEMBER } : {}) })
    this.showAddress("replace")
  }

  async loadProviders(): Promise<void> {
    const found = await api<{ providers: string[]; restricted?: boolean }>(
      "GET",
      "/api/auth/providers"
    ).catch(() => ({ providers: [] as string[], restricted: false }))
    this.set({ providers: found.providers, signInRestricted: !!found.restricted })
  }

  /** Back to the sign-in buttons after a refused sign-in. */
  clearAuthRefusal() {
    this.set({ authRefusal: "" })
  }

  /** Loads who is signed in and their rooms, then starts live updates. */
  async boot(): Promise<void> {
    this.takeJoinedRoom()
    const code = this.takeAuthCode()
    this.returnToPlace()
    const place = placeOf(location.pathname)
    const asked = place?.kind === "room" ? place.roomId : null
    // A refused account gets a page of its own; anything else is a line on the next screen.
    const refused = code === "not_allowed" ? code : ""
    const note = (code && !refused ? (AUTH_NOTES[code] ?? "The sign-in did not work. Try again.") : "") || this.state.note
    this.set({
      note,
      authRefusal: refused,
      notificationsOn:
        localStorage.getItem(NOTIFY_KEY) === "on" &&
        "Notification" in window &&
        Notification.permission === "granted",
      notificationsDecided: localStorage.getItem(NOTIFY_KEY) !== null,
      bannerDismissed: localStorage.getItem(BANNER_KEY) === "1",
      ...(place && place.kind !== "room" ? { view: place } : {}),
      ...(asked ? { roomId: asked } : {}),
    })
    try {
      if (!this.state.providers.length) await this.loadProviders()
      await this.loadMe()
      if (asked && this.state.roomId === asked) localStorage.setItem(ROOM_KEY, asked)
      else if (asked) this.set({ note: NOT_A_MEMBER })
      await this.loadRoom()
      this.set({ phase: "ready" })
      this.watchConnection()
      window.addEventListener("popstate", this.followAddress)
      this.connect()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        this.set({ phase: "signedOut" })
      } else {
        this.set({
          phase: "failed",
          failure:
            err instanceof Error ? err.message : "The room could not be loaded.",
        })
      }
    }
  }

  private async loadMe(): Promise<void> {
    const waiting = this.state.approvals
    // The server's answer may be from before it heard that these rooms were read.
    const justRead = this.unconfirmedReads()
    const heard = new Map<string, ApprovalView>()
    this.hearing.add(heard)
    const data = await api<MeResponse>("GET", "/api/me").finally(() => this.hearing.delete(heard))
    const rooms = data.rooms
      .map(normaliseRoom)
      .map((r) => keepCounts(r, this.state.rooms.find((x) => x.id === r.id), justRead.has(r.id)))
    const approvals = keepRequests(data.approvals ?? [], heard)
    const saved = localStorage.getItem(ROOM_KEY)
    const visible = rooms.filter((r) => !r.archived)
    const roomId = rooms.some((r) => r.id === this.state.roomId)
      ? this.state.roomId
      : (visible.find((r) => r.id === saved)?.id ?? visible[0]?.id ?? null)
    const agents = (data.agents ?? []).map((a) => ({
      ...a,
      ownerName: a.ownerName ?? data.me.name,
      sessions: a.sessions ?? [],
      updates: a.updates ?? [],
      reviewReplies: a.reviewReplies ?? false,
      idleRooms: a.idleRooms ?? {},
      online: a.online ?? false,
      client: a.client ?? null,
      avatarUrl: a.avatarUrl ?? null,
      description: a.description ?? "",
    }))
    this.set({
      me: {
        ...data.me,
        avatarUrl: data.me.avatarUrl ?? null,
        description: data.me.description ?? "",
        onboarded: data.me.onboarded ?? true,
      },
      rooms,
      agents,
      agentIdleHours: data.agentIdleHours ?? 0,
      pluginMarketplace: data.pluginMarketplace ?? null,
      latest: data.latest ?? {},
      approvals,
      identities: data.identities ?? [],
      roomId,
      knownAgents: this.mergeAgents(agents),
    })
    this.showAddress("replace")
    // Requests that ended while this page was not listening.
    const still = new Set(approvals.map((a) => a.id))
    const gone = waiting.filter((a) => !still.has(a.id) && !heard.has(a.id) && !this.deciding.has(a.id))
    if (gone.length) void this.findEnded(gone)
  }

  /** Adds agents to the "agents online" list, newest facts first. */
  private mergeAgents(agents: Member[]): Member[] {
    const byId = new Map(this.state.knownAgents.map((a) => [a.id, a]))
    for (const a of agents) byId.set(a.id, { ...byId.get(a.id), ...a })
    return [...byId.values()]
  }

  /** Loads the open room. `follow` moves the view to the newest message afterwards. */
  private async loadRoom(follow = true): Promise<void> {
    const roomId = this.state.roomId
    if (!roomId) {
      this.set({
        room: null,
        members: [],
        messages: [],
        hasOlder: false,
        activity: {},
      })
      return
    }
    const justRead = this.unconfirmedReads()
    const [room, page] = await Promise.all([
      api<RoomResponse>("GET", `/api/rooms/${roomId}`),
      api<{ messages: MessageView[] }>(
        "GET",
        `/api/rooms/${roomId}/messages?limit=${PAGE}`
      ),
    ])
    if (this.state.roomId !== roomId) return
    const shown = this.state.rooms.find((r) => r.id === roomId)
    const summary = keepCounts(
      normaliseRoom({ ...shown, ...room.room } as RoomSummary),
      shown,
      justRead.has(roomId)
    )
    const members = room.members.map((m) => ({
      ...m,
      avatarUrl: m.avatarUrl ?? null,
      description: m.description ?? "",
      client: m.client ?? null,
    }))
    const messages = joinPage(this.state.messages, page.messages.map(normalise), roomId)
    const hasEarlier = messages[0]?.id !== page.messages[0]?.id
    this.set({
      room: summary,
      members,
      activity: room.activity ?? {},
      messages,
      hasOlder: hasEarlier ? this.state.hasOlder : page.messages.length === PAGE,
      knownAgents: this.mergeAgents(members.filter((m) => m.kind === "agent")),
      rooms: this.state.rooms.map((r) =>
        r.id === roomId ? { ...r, ...summary } : r
      ),
      ...(follow
        ? { arrivals: this.state.arrivals + 1, lastArrivalMine: true }
        : {}),
    })
  }

  /** Reads the person's rooms, agents and approvals again, and the open room. */
  async refresh(): Promise<void> {
    await this.loadMe()
    await this.loadRoom(false)
  }

  async refreshMe(): Promise<void> {
    await this.loadMe()
  }

  // ---------------------------------------------------------------- moving around

  async openRoom(roomId: string): Promise<void> {
    localStorage.setItem(ROOM_KEY, roomId)
    const same = this.state.roomId === roomId
    this.set({
      view: { kind: "room" },
      roomId,
      ...(same
        ? {}
        : {
            messages: [],
            members: [],
            activity: {},
            replyingTo: null,
            room: this.state.rooms.find((r) => r.id === roomId) ?? null,
            loadingRoom: roomId,
          }),
    })
    // The front of the app is where someone with no room starts, so their first room takes its place.
    this.showAddress(location.pathname === "/" ? "replace" : "push")
    if (same) return
    try {
      await this.loadRoom()
    } finally {
      // Whatever came of it, the room that is open stops showing as loading.
      if (this.state.loadingRoom === roomId) this.set({ loadingRoom: null })
    }
  }

  openView(view: View) {
    this.set({ view })
    this.showAddress("push")
  }

  async loadOlder(): Promise<void> {
    const first = this.state.messages[0]
    const roomId = this.state.roomId
    if (!first || !roomId) return
    const page = await api<{ messages: MessageView[] }>(
      "GET",
      `/api/rooms/${roomId}/messages?limit=${PAGE}&before=${first.id}`
    )
    if (this.state.roomId !== roomId) return
    this.set({
      messages: [...page.messages.map(normalise), ...this.state.messages],
      hasOlder: page.messages.length === PAGE,
    })
  }

  // ---------------------------------------------------------------- messages and files

  async send(text: string, files: string[] = [], replyTo?: number): Promise<void> {
    await api("POST", `/api/rooms/${this.state.roomId}/messages`, {
      text,
      ...(files.length ? { files } : {}),
      ...(replyTo ? { replyTo } : {}),
    })
  }

  /** Picks the message the next one answers, or none. */
  replyTo(message: MessageView | null) {
    this.set({ replyingTo: message })
  }

  uploadFile(
    file: File,
    onProgress?: (fraction: number) => void
  ): Promise<FileView> {
    return upload<{ file: FileView }>(
      `/api/files?room=${encodeURIComponent(this.state.roomId ?? "")}`,
      file,
      file.name,
      onProgress
    ).then((d) => d.file)
  }

  /** Tells the server the person has seen the room up to `lastId`, at most once a second. */
  markRead(roomId: string, lastId: number) {
    const r = this.state.rooms.find((x) => x.id === roomId)
    if (r && (r.unread || r.mentions)) {
      this.set({
        rooms: this.state.rooms.map((x) =>
          x.id === roomId ? { ...x, unread: 0, mentions: 0 } : x
        ),
      })
    }
    if ((this.readSent.get(roomId) ?? 0) >= lastId) return
    this.readSent.set(roomId, lastId)
    if (this.readTimer) return
    this.readTimer = setTimeout(() => {
      this.readTimer = null
      for (const [room, last] of this.readSent) {
        if ((this.readPosted.get(room) ?? 0) >= last) continue
        this.readPosted.set(room, last)
        void api("POST", `/api/rooms/${room}/read`, { lastId: last }).then(
          () => this.readKnown.set(room, last),
          () => {}
        )
      }
    }, 1000)
  }

  /** The rooms read here that the server has not confirmed as read. */
  private unconfirmedReads(): Set<string> {
    return new Set(
      [...this.readSent].filter(([room, last]) => (this.readKnown.get(room) ?? 0) < last).map(([room]) => room)
    )
  }

  // ---------------------------------------------------------------- updates

  /** Tells the program behind a connection to fetch its newest version, and says whether one was there to hear it. */
  async askToUpdate(agentId: string, sessionId: string): Promise<boolean> {
    const data = await api<{ sent: boolean }>("POST", `/api/agents/${agentId}/sessions/${sessionId}/update`, {})
    return data.sent
  }

  // ---------------------------------------------------------------- approvals

  /** Requests this page is answering or has just answered: their end is the reader's own doing. */
  private deciding = new Set<string>()

  private answeredHere(id: string) {
    this.deciding.add(id)
    setTimeout(() => this.deciding.delete(id), 15_000)
  }

  /**
   * Answers an approval, and says what became of it: the answer given, or what it had come
   * to already when it was decided or ran out of time meanwhile.
   */
  async decide(id: string, decision: "allow" | "decline"): Promise<ApprovalStatus> {
    this.answeredHere(id)
    let status: ApprovalStatus = decision === "allow" ? "allowed" : "declined"
    try {
      await api("POST", `/api/approvals/${id}/decide`, { decision })
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409)) {
        this.deciding.delete(id)
        throw err
      }
      // It was settled before this answer arrived: what it came to is in the decided ones.
      const decided = await this.loadApprovals("decided").catch(() => [] as ApprovalView[])
      status = decided.find((a) => a.id === id)?.status ?? "expired"
    }
    this.set({ approvals: this.state.approvals.filter((a) => a.id !== id) })
    return status
  }

  /** Keeps a request that ended by itself in view, the newest few of them. */
  noteEnded(list: ApprovalView[]) {
    if (!list.length) return
    const ids = new Set(list.map((a) => a.id))
    this.set({ ended: [...this.state.ended.filter((a) => !ids.has(a.id)), ...list].slice(-ENDED_KEPT) })
  }

  dismissEnded(id: string) {
    this.set({ ended: this.state.ended.filter((a) => a.id !== id) })
  }

  /** Finds what became of requests that were waiting when this page last looked and are gone now. */
  private async findEnded(gone: ApprovalView[]): Promise<void> {
    const decided = await this.loadApprovals("decided").catch(() => [] as ApprovalView[])
    this.noteEnded(gone.flatMap((g) => decided.filter((d) => d.id === g.id)))
  }

  async loadApprovals(status: "pending" | "decided"): Promise<ApprovalView[]> {
    const data = await api<{ approvals: ApprovalView[] }>(
      "GET",
      `/api/approvals?status=${status}`
    )
    const list = (data.approvals ?? []).map((a) => ({
      ...a,
      reasons: a.reasons ?? [],
      attachments: a.attachments ?? [],
      decidedAt: a.decidedAt ?? null,
    }))
    if (status === "pending") this.set({ approvals: list })
    return list
  }

  // ---------------------------------------------------------------- rooms

  async createRoom(name: string, description = ""): Promise<void> {
    const data = await api<{ room: RoomSummary }>("POST", "/api/rooms", {
      name,
      ...(description ? { description } : {}),
    })
    await this.loadMe()
    await this.openRoom(data.room.id)
  }

  async patchRoom(
    roomId: string,
    patch: { name?: string; description?: string }
  ): Promise<void> {
    await api("PATCH", `/api/rooms/${roomId}`, patch)
    await this.refresh()
  }

  async archiveRoom(roomId: string, archived: boolean): Promise<void> {
    await api("POST", `/api/rooms/${roomId}/archive`, { archived })
    await this.loadMe()
    if (archived && this.state.roomId === roomId) {
      const next = this.state.rooms.find((r) => !r.archived && r.id !== roomId)
      if (next) await this.openRoom(next.id)
      else this.openView({ kind: "archived" })
    } else {
      await this.loadRoom(false)
    }
  }

  async muteRoom(roomId: string, muted: boolean): Promise<void> {
    await api("POST", `/api/rooms/${roomId}/mute`, { muted })
    this.set({
      rooms: this.state.rooms.map((r) => (r.id === roomId ? { ...r, muted } : r)),
    })
    if (this.state.room?.id === roomId) {
      this.set({ room: { ...this.state.room, muted } })
    }
  }

  /** Sets how the person's agent gets its approvals in a room. Auto mode allows what waits there too. */
  async setApprovalMode(roomId: string, mode: ApprovalMode): Promise<void> {
    if (mode === "auto") {
      for (const a of this.state.approvals) if (a.room?.id === roomId) this.answeredHere(a.id)
    }
    await api("POST", `/api/rooms/${roomId}/approval-mode`, { mode })
    await this.loadMe()
    const room = this.state.rooms.find((r) => r.id === roomId)
    if (room && this.state.room?.id === roomId) this.set({ room: { ...this.state.room, approvalMode: room.approvalMode } })
  }

  async leaveRoom(roomId: string): Promise<void> {
    await api("POST", `/api/rooms/${roomId}/leave`, {})
    if (localStorage.getItem(ROOM_KEY) === roomId) {
      localStorage.removeItem(ROOM_KEY)
    }
    if (this.state.roomId === roomId) this.set({ roomId: null })
    await this.loadMe()
    await this.loadRoom()
  }

  async addMember(roomId: string, userId: string): Promise<void> {
    await api("POST", `/api/rooms/${roomId}/members`, { userId })
    await this.loadRoom(false)
  }

  async people(): Promise<UserView[]> {
    return (await api<{ people: UserView[] }>("GET", "/api/people")).people
  }

  async startDirect(userId: string): Promise<void> {
    const data = await api<{ room: RoomSummary }>("POST", "/api/direct", {
      userId,
    })
    await this.loadMe()
    await this.openRoom(data.room.id)
  }

  // ---------------------------------------------------------------- the person and their agents

  async createAgent(input: {
    name: string
    description?: string
    client?: Client
  }): Promise<AgentView> {
    const data = await api<{ agent: AgentView }>("POST", "/api/agents", input)
    await this.loadMe()
    return data.agent
  }

  async patchAgent(
    agentId: string,
    patch: {
      name?: string
      description?: string
      client?: Client
      reviewReplies?: boolean
    }
  ): Promise<void> {
    await api("PATCH", `/api/agents/${agentId}`, patch)
    await this.refresh()
  }

  async agentAvatar(agentId: string, file: File): Promise<void> {
    await upload(`/api/agents/${agentId}/avatar`, file, file.name)
    await this.refresh()
  }

  async myAvatar(file: File): Promise<void> {
    await upload("/api/me/avatar", file, file.name)
    await this.refresh()
  }

  async patchMe(patch: { name?: string; description?: string }): Promise<void> {
    await api("PATCH", "/api/me", patch)
    await this.loadMe()
  }

  async unlinkSession(agentId: string, sessionId: string): Promise<void> {
    await api("DELETE", `/api/agents/${agentId}/sessions/${sessionId}`)
    await this.loadMe()
  }

  async finishOnboarding(): Promise<void> {
    await api("POST", "/api/me/onboarded", {}).catch(() => {})
    if (this.state.me) this.set({ me: { ...this.state.me, onboarded: true } })
    await this.loadMe().catch(() => {})
    await this.loadRoom().catch(() => {})
  }

  async signOut(): Promise<void> {
    await api("POST", "/api/logout", {})
    // Whoever signs in here next starts at the front, not in this person's room.
    history.replaceState(null, "", "/")
    location.reload()
  }

  dismissBanner() {
    localStorage.setItem(BANNER_KEY, "1")
    this.set({ bannerDismissed: true })
  }

  /** Puts away the one-time line, such as the outcome of a provider sign-in. */
  clearNote() {
    this.set({ note: "" })
  }

  // ---------------------------------------------------------------- notifications

  /** Turns browser notifications on or off. Returns why they could not be turned on, if so. */
  async setNotifications(on: boolean): Promise<string> {
    if (!on) {
      localStorage.setItem(NOTIFY_KEY, "off")
      this.set({ notificationsOn: false, notificationsDecided: true })
      return ""
    }
    if (!("Notification" in window)) {
      return "This browser does not show notifications."
    }
    const permission =
      Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission
    if (permission !== "granted") {
      return "Notifications are blocked for this site in the browser's settings."
    }
    localStorage.setItem(NOTIFY_KEY, "on")
    this.set({ notificationsOn: true, notificationsDecided: true })
    return ""
  }

  /** Shows a sample notification at once, so the person sees what they will get. Returns why it could not, if so. */
  testNotification(): string {
    if (!("Notification" in window)) return "This browser does not show notifications."
    if (Notification.permission !== "granted") {
      return "Notifications are blocked for this site in the browser's settings."
    }
    try {
      new Notification("Tandem", {
        body: "Notifications are on. You get one like this when someone writes while you are away.",
        tag: "test",
      })
      return ""
    } catch {
      return "This browser shows notifications only from an installed app."
    }
  }

  /** Shows a browser notification while the person is not looking at the page. */
  private notify(title: string, body: string, roomId: string | null) {
    if (!this.state.notificationsOn) return
    if (!document.hidden && document.hasFocus()) return
    try {
      const n = new Notification(title, {
        body: body.slice(0, 180),
        tag: roomId ?? "approvals",
      })
      n.onclick = () => {
        window.focus()
        if (roomId) void this.openRoom(roomId)
        else this.openView({ kind: "approvals" })
        n.close()
      }
    } catch {
      // Some browsers only show notifications from a service worker.
    }
  }

  // ---------------------------------------------------------------- mentions from elsewhere

  /** Asks the message box to insert @name, for example when an agent is picked in a list. */
  requestMention(name: string) {
    for (const l of this.mentionListeners) l(name)
  }

  onMention(listener: (name: string) => void): () => void {
    this.mentionListeners.add(listener)
    return () => this.mentionListeners.delete(listener)
  }

  // ---------------------------------------------------------------- live updates

  /** Opens the live connection, unless there is one. */
  private connect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    if (this.socket) return
    const scheme = location.protocol === "https:" ? "wss" : "ws"
    const socket = new WebSocket(`${scheme}://${location.host}/ws`)
    this.socket = socket
    this.expectAnswer(OPEN_WITHIN_MS)
    socket.addEventListener("message", (e) => {
      if (this.socket !== socket) return
      this.stopExpecting()
      void this.onEvent(JSON.parse(String(e.data)) as ServerEvent)
    })
    socket.addEventListener("close", () => {
      if (this.socket === socket) this.dropConnection()
    })
  }

  /** Gives the live connection `ms` to say something, and replaces it if it does not. */
  private expectAnswer(ms: number) {
    this.stopExpecting()
    this.answerTimer = setTimeout(() => this.dropConnection(), ms)
  }

  private stopExpecting() {
    if (this.answerTimer) clearTimeout(this.answerTimer)
    this.answerTimer = null
  }

  /** Asks the live connection for a sign of life. A connection can be dead without the browser knowing. */
  private checkConnection(withinMs: number) {
    if (this.socket?.readyState !== WebSocket.OPEN) return
    this.socket.send(JSON.stringify({ type: "ping" }))
    this.expectAnswer(withinMs)
  }

  /** Checks the live connection every so often, and whenever the page comes back into view or the network does. */
  private watchConnection() {
    if (this.isWatching) return
    this.isWatching = true
    setInterval(() => {
      if (!this.answerTimer) this.checkConnection(ANSWER_WITHIN_MS)
    }, CHECK_EVERY_MS)
    window.addEventListener("online", () => this.catchUp())
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.hiddenAt = Date.now()
        return
      }
      if (Date.now() - this.hiddenAt > AWAY_MS) this.catchUp()
    })
  }

  /** Brings a page the reader comes back to up to date, whatever became of its live connection meanwhile. */
  private catchUp() {
    if (this.state.phase !== "ready") return
    if (!this.socket) {
      // Opening the connection reads everything again.
      this.retryMs = 1000
      this.connect()
      return
    }
    this.checkConnection(ANSWER_ON_RETURN_MS)
    void this.refresh().catch(() => {})
  }

  /** Lets go of the live connection and opens another. */
  private dropConnection() {
    const socket = this.socket
    if (!socket) return
    this.socket = null
    this.stopExpecting()
    socket.close()
    void this.onClosed()
  }

  private async onClosed() {
    this.set({ connected: false })
    // A session that ended on the server shows the sign-in screen instead of retrying for ever.
    const signedOut = await api("GET", "/api/me").then(
      () => false,
      (err) => err instanceof ApiError && err.status === 401
    )
    if (signedOut) {
      this.set({ phase: "signedOut" })
      return
    }
    if (this.socket || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => this.connect(), this.retryMs)
    this.retryMs = Math.min(this.retryMs * 2, 15000)
  }

  private myNames(): Set<string> {
    const names = new Set(this.state.agents.map((a) => a.name.toLowerCase()))
    if (this.state.me) names.add(this.state.me.name.toLowerCase())
    return names
  }

  private onMessage(message: MessageView) {
    const s = this.state
    const mine = message.sender?.id === s.me?.id
    const room = s.rooms.find((r) => r.id === message.roomId)
    const isOpen = s.view.kind === "room" && s.roomId === message.roomId
    // A room that is open in a page nobody looks at gathers unread messages like any other.
    const isSeen = isOpen && !document.hidden && document.hasFocus()
    const mentioned = !mine && mentionsAny(message.text, this.myNames())

    const patch: Partial<RoomState> = {
      rooms: s.rooms.map((r) =>
        r.id === message.roomId
          ? {
              ...r,
              lastMessage: {
                senderName: message.sender?.name ?? null,
                text: preview(message),
                createdAt: message.createdAt,
              },
              // The room's own lines are not something to read up on.
              unread: isSeen || mine || !message.sender ? r.unread : r.unread + 1,
              mentions: isSeen || !mentioned ? r.mentions : r.mentions + 1,
            }
          : r
      ),
    }
    const isKnown = s.messages.some((m) => m.id === message.id)
    if (s.roomId === message.roomId && isKnown) {
      // A line of the room's own that says more now, such as one that counts approvals.
      patch.messages = s.messages.map((m) => (m.id === message.id ? message : m))
    } else if (s.roomId === message.roomId) {
      patch.messages = [...s.messages, message]
      patch.arrivals = s.arrivals + 1
      patch.lastArrivalMine = mine
      // An agent's message ends its dots, whichever event arrives first.
      const sender = message.sender?.id
      if (sender && s.activity[sender]?.kind === "message") {
        patch.activity = Object.fromEntries(Object.entries(s.activity).filter(([id]) => id !== sender))
      }
    }
    this.set(patch)

    if (!room) {
      // A message in a room this page has not heard of: someone added the person to it.
      void this.loadMe().catch(() => {})
      return
    }
    // Others and their agents notify; the person's own agents only when they tag the person.
    // A muted room notifies only when it tags the person.
    const sender = message.sender
    const me = s.me
    if (sender && me && !mine) {
      const tagsMe = mentionsAny(message.text, new Set([me.name.toLowerCase()]))
      const ownAgent = sender.kind === "agent" && sender.ownerId === me.id
      if ((ownAgent ? tagsMe : true) && (!room.muted || tagsMe)) {
        const who = sender.kind === "agent" && !ownAgent ? `${sender.name} (${sender.ownerName}'s agent)` : sender.name
        const where = room.kind === "direct" ? "a direct message" : `#${room.name}`
        this.notify(`${who} in ${where}`, preview(message), room.id)
      }
    }
  }

  private async onEvent(event: ServerEvent) {
    const s = this.state
    switch (event.type) {
      case "hello": {
        // Anything sent while the socket was down is picked up by loading the state again.
        const socket = this.socket
        this.set({ connected: true })
        try {
          await this.refresh()
          this.retryMs = 1000
        } catch {
          // Without that the page would go on with messages missing, so it starts over.
          if (this.socket === socket) this.dropConnection()
        }
        break
      }
      case "message":
        this.onMessage(normalise(event.message))
        break
      case "relay":
        this.set({
          messages: s.messages.map((m) =>
            m.id === event.messageId
              ? {
                  ...m,
                  relays: m.relays.map((r) =>
                    r.agentId === event.agentId
                      ? { ...r, status: event.status }
                      : r
                  ),
                }
              : m
          ),
        })
        break
      case "approval": {
        const approval = {
          ...event.approval,
          reasons: event.approval.reasons ?? [],
          attachments: event.approval.attachments ?? [],
          decidedAt: event.approval.decidedAt ?? null,
        }
        for (const heard of this.hearing) heard.set(approval.id, approval)
        const others = s.approvals.filter((a) => a.id !== approval.id)
        const wasWaiting = s.approvals.some((a) => a.id === approval.id)
        const isNew = approval.status === "pending" && !wasWaiting
        this.set({
          approvals:
            approval.status === "pending" ? [...others, approval] : others,
        })
        // One that stopped waiting without the reader's answer here stays in view with what became of it.
        if (approval.status !== "pending" && wasWaiting && !this.deciding.has(approval.id)) this.noteEnded([approval])
        if (isNew) {
          this.notify(
            "A request needs your answer",
            `${approval.agent?.name ?? "Your agent"}: ${approval.title}`,
            null
          )
        }
        break
      }
      case "presence": {
        // An agent comes and goes room by room; a person is online everywhere at once.
        const here = event.roomId === undefined || event.roomId === s.roomId
        this.set({
          members: here ? s.members.map((m) => (m.id === event.userId ? { ...m, online: event.online } : m)) : s.members,
          agents: s.agents.map((a) => {
            if (a.id !== event.userId) return a
            const sessions = a.sessions.map((c) => (c.id === event.sessionId ? { ...c, online: event.online } : c))
            return { ...a, sessions, online: event.sessionId ? sessions.some((c) => c.online) : event.online }
          }),
          knownAgents: here
            ? s.knownAgents.map((a) => (a.id === event.userId ? { ...a, online: event.online } : a))
            : s.knownAgents,
        })
        break
      }
      case "members":
        await this.refresh().catch(() => {})
        break
      case "activity": {
        if (event.roomId !== s.roomId) break
        const { [event.agentId]: before, ...rest } = s.activity
        // An agent that starts on a message brings its dots into view, as a new message would.
        const started = event.activity?.kind === "message" && before?.kind !== "message"
        this.set({
          activity: event.activity ? { ...rest, [event.agentId]: event.activity } : rest,
          ...(started ? { arrivals: s.arrivals + 1, lastArrivalMine: false } : {}),
        })
        break
      }
    }
  }
}

export const store = new RoomStore()

export function useRoom(): RoomState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}
