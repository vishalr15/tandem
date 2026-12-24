import * as React from "react"
import { ArrowDown, Loader2 } from "lucide-react"
import { cn } from "cn"

import { computerOf } from "@/lib/format"
import { identityKey } from "@/lib/identity"
import { store, useRoom } from "@/lib/store"
import type { ActivityView, Member } from "@/lib/types"
import { MemberAvatar } from "@/components/room/member-avatar"
import { MessageBubble } from "@/components/room/message-bubble"
import { Button } from "@/components/ui/button"

const NEAR_BOTTOM_PX = 80
/** Earlier messages are fetched once the reader is this close to the top of what is loaded. */
const NEAR_TOP_PX = 400
/** Messages from one sender this close together are shown as one group. */
const GROUP_WITHIN_MS = 5 * 60 * 1000

/**
 * An agent at work on one of the room's messages, on its owner's side: its avatar, whose
 * message it is and how that starts, then three dots, or that it waits for its owner.
 */
function WorkingRow({
  agent,
  work,
  right,
  readerName,
}: {
  agent: Member
  work: Extract<ActivityView, { kind: "message" }>
  right: boolean
  readerName?: string
}) {
  const doing = !work.from ? "is replying" : `is working on ${work.from === readerName ? "your" : `${work.from}'s`} message`
  return (
    <div
      className={cn(
        "mt-[22px] flex gap-3",
        right && "flex-row-reverse self-end"
      )}
      aria-live="polite"
    >
      <MemberAvatar
        name={agent.name}
        kind={agent.kind}
        avatarUrl={agent.avatarUrl}
        identity={identityKey(agent)}
      />
      <div className={cn("flex flex-col gap-1", right && "items-end")}>
        <span className="type-label font-normal text-muted-foreground">
          <span className="text-[13px] font-semibold text-foreground">
            {agent.name}
          </span>{" "}
          {doing}
        </span>
        {work.from && work.text && (
          <span className="line-clamp-1 max-w-[min(28rem,70vw)] type-label font-normal text-muted-foreground">
            “{work.text}”
          </span>
        )}
        {work.waiting ? (
          <span className="flex h-6 items-center type-label font-normal text-muted-foreground">
            Waiting for {right ? "you" : agent.ownerName} on {computerOf(agent.ownerName, right)}
          </span>
        ) : (
          <div
            className="flex h-6 items-center gap-1"
            role="img"
            aria-label={`${agent.name} ${doing}`}
          >
            <span className="typing-dot" />
            <span className="typing-dot [animation-delay:0.15s]" />
            <span className="typing-dot [animation-delay:0.3s]" />
          </div>
        )}
      </div>
    </div>
  )
}

/** One line for an agent that is busy with other work on its owner's computer, so the room knows why it is quiet. */
function BusyLine({ agent, waiting, right }: { agent: Member; waiting: boolean; right: boolean }) {
  return (
    <p
      className={cn("mt-3 type-label font-normal text-muted-foreground", right && "self-end text-right")}
      aria-live="polite"
    >
      <span className="font-medium text-foreground">{agent.name}</span>{" "}
      {waiting
        ? `waits for ${right ? "you" : agent.ownerName} on ${computerOf(agent.ownerName, right)}`
        : `is busy with other work on ${computerOf(agent.ownerName, right)}`}
    </p>
  )
}

/** Stands in for a room's messages while they are fetched: the shapes of a few of them, at the end where the newest will be. */
function RoomLoading() {
  const rows: [width: string, right: boolean][] = [
    ["w-56", false],
    ["w-72", true],
    ["w-44", true],
    ["w-64", false],
  ]
  return (
    <div className="room-loading flex flex-col gap-5" role="status" aria-label="Loading the room">
      {rows.map(([width, right], i) => (
        <div key={i} className={cn("flex animate-pulse items-end gap-3", right && "flex-row-reverse")}>
          <span className="size-8 shrink-0 rounded-full bg-control" />
          <span className={cn("h-10 max-w-[70%] rounded-2xl bg-control", width)} />
        </div>
      ))}
    </div>
  )
}

/**
 * The room's messages, scrolling under the room header and the message box. It follows new
 * ones while the reader is at the end, and stays put otherwise. Earlier messages are fetched
 * as the reader scrolls up toward them, with the message they were reading kept in place.
 * After a switch to the room, placeholders stand in until its messages are here, and those
 * then fade in.
 */
export function MessageList({ bottomSpace }: { bottomSpace: number }) {
  const {
    messages,
    members,
    hasOlder,
    arrivals,
    lastArrivalMine,
    activity,
    roomId,
    loadingRoom,
    me,
  } = useRoom()
  const isLoading = !!roomId && loadingRoom === roomId
  const box = React.useRef<HTMLDivElement>(null)
  const content = React.useRef<HTMLDivElement>(null)
  const nearBottom = React.useRef(true)
  const seenArrivals = React.useRef(0)
  const olderFromBottom = React.useRef<number | null>(null)
  /** Where the fetch of earlier messages stands. */
  const fetchingEarlier = React.useRef(false)
  const [earlier, setEarlier] = React.useState<"idle" | "fetching" | "failed">("idle")
  /** Whether the end of the room is in view, and the last message the reader had in view there. */
  const [atBottom, setAtBottom] = React.useState(true)
  const [seenId, setSeenId] = React.useState(0)
  const names = React.useMemo(
    () => new Set(members.map((m) => m.name.toLowerCase())),
    [members]
  )
  const byId = React.useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members]
  )
  const atWork = Object.entries(activity).flatMap(([id, work]) => {
    const agent = byId.get(id)
    return agent ? [{ agent, work }] : []
  })
  /**
   * For each agent, the newest message it was handed and has not spoken after: the one that
   * says so when other work keeps the agent from it.
   */
  const heldUp = React.useMemo(() => {
    const spoke = new Map<string, number>()
    const handed = new Map<string, number>()
    for (const m of messages) {
      if (m.sender) spoke.set(m.sender.id, m.id)
      for (const r of m.relays) if (r.addressed && (r.status === "ready" || r.status === "delivered")) handed.set(r.agentId, m.id)
    }
    return new Map([...handed].filter(([agentId, id]) => id > (spoke.get(agentId) ?? 0)))
  }, [messages])

  /** Marks the room read while the newest message is in view and the window has focus. */
  const markRead = React.useCallback(() => {
    const last = messages[messages.length - 1]
    if (!roomId || !last || !nearBottom.current) return
    if (document.hidden || !document.hasFocus()) return
    store.markRead(roomId, last.id)
  }, [messages, roomId])

  React.useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    if (olderFromBottom.current !== null) {
      // Earlier messages were added above: keep the same message under the reader's eyes.
      el.scrollTop = el.scrollHeight - olderFromBottom.current
      olderFromBottom.current = null
    } else if (
      nearBottom.current ||
      (arrivals !== seenArrivals.current && lastArrivalMine)
    ) {
      el.scrollTop = el.scrollHeight
      nearBottom.current = true
    }
    seenArrivals.current = arrivals
  }, [messages, arrivals, lastArrivalMine])

  React.useEffect(() => {
    markRead()
    window.addEventListener("focus", markRead)
    document.addEventListener("visibilitychange", markRead)
    return () => {
      window.removeEventListener("focus", markRead)
      document.removeEventListener("visibilitychange", markRead)
    }
  }, [markRead])

  // The list gets shorter when request cards or the keyboard appear below it, and its
  // content gets taller when a picture in a message finishes loading.
  React.useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (nearBottom.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    if (content.current) observer.observe(content.current)
    return () => observer.disconnect()
  }, [])

  /** Fetches the page of messages before the earliest one loaded. One fetch runs at a time. */
  const showEarlier = React.useCallback(async () => {
    const el = box.current
    if (!el || fetchingEarlier.current) return
    fetchingEarlier.current = true
    setEarlier("fetching")
    olderFromBottom.current = el.scrollHeight - el.scrollTop
    try {
      await store.loadOlder()
      setEarlier("idle")
    } catch {
      olderFromBottom.current = null
      setEarlier("failed")
    } finally {
      fetchingEarlier.current = false
    }
  }, [])

  // A page that does not fill the view, or that leaves the reader at its top, brings the one before it.
  React.useEffect(() => {
    const el = box.current
    if (!el || !hasOlder || isLoading || earlier !== "idle") return
    if (el.scrollTop < NEAR_TOP_PX) void showEarlier()
  }, [messages, hasOlder, isLoading, earlier, showEarlier])

  // Messages from others that arrived since the reader last had the end of the room in view.
  const unseen = seenId
    ? messages.filter((m) => m.id > seenId && m.sender?.id !== me?.id).length
    : 0

  function toLatest() {
    const el = box.current
    if (!el) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" })
  }

  return (
    <>
      <div
        ref={box}
        role="log"
        aria-live="polite"
        className="pane-scroll absolute inset-0 overflow-y-auto overscroll-contain"
        onScroll={(e) => {
          const el = e.currentTarget
          nearBottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
          setAtBottom(nearBottom.current)
          if (hasOlder && earlier === "idle" && el.scrollTop < NEAR_TOP_PX) void showEarlier()
          if (nearBottom.current) {
            setSeenId(messages[messages.length - 1]?.id ?? 0)
            markRead()
          }
        }}
      >
        <div
          ref={content}
          className={cn(
            "flex min-h-full flex-col px-4 pt-[calc(76px+env(safe-area-inset-top))] md:px-8 md:pt-[72px]",
            !isLoading && "room-loaded"
          )}
        >
          {messages.length === 0 && !isLoading && (
            <div className="m-auto max-w-sm px-6 text-center">
              <p className="type-title">No messages yet</p>
              <p className="mt-1 type-body-sm text-muted-foreground">
                Say hello, or type @ to tag a person or an agent.
              </p>
            </div>
          )}
          <div className="mt-auto" />
          {/* The line above the first message keeps one height, so the messages do not move as it changes. */}
          {messages.length > 0 && (
            <div className="flex h-9 shrink-0 items-center justify-center type-label font-normal text-muted-foreground">
              {!hasOlder ? (
                "This is where the room begins."
              ) : earlier === "failed" ? (
                <Button variant="ghost" size="sm" onClick={() => void showEarlier()}>
                  Earlier messages could not be fetched. Try again
                </Button>
              ) : (
                <span className={cn("flex items-center gap-1.5", earlier !== "fetching" && "invisible")} role="status">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden /> Fetching earlier messages
                </span>
              )}
            </div>
          )}
          {isLoading && <RoomLoading />}
          {messages.map((m, i) => {
            const prev = messages[i - 1]
            const continues =
              !!prev?.sender &&
              prev.sender.id === m.sender?.id &&
              !prev.relays.some((r) => r.addressed) &&
              m.createdAt - prev.createdAt < GROUP_WITHIN_MS
            return (
              <MessageBubble
                key={m.id}
                message={m}
                names={names}
                continues={continues}
                afterLine={!!prev && !prev.sender}
                first={i === 0}
                sender={m.sender ? byId.get(m.sender.id) : undefined}
                activity={activity}
                heldUp={heldUp}
                readerName={me?.name}
                mine={!!m.sender && m.sender.id === me?.id}
                right={
                  !!m.sender &&
                  !!me &&
                  (m.sender.id === me.id || m.sender.ownerId === me.id)
                }
              />
            )
          })}
          {atWork.map(({ agent, work }) =>
            work.kind === "message" ? (
              <WorkingRow key={agent.id} agent={agent} work={work} right={agent.ownerId === me?.id} readerName={me?.name} />
            ) : (
              <BusyLine key={agent.id} agent={agent} waiting={work.waiting} right={agent.ownerId === me?.id} />
            )
          )}
          <div
            aria-hidden
            className="shrink-0"
            style={{ height: bottomSpace }}
          />
        </div>
      </div>
      {!atBottom && (
        <button
          type="button"
          onClick={toLatest}
          aria-label={
            unseen
              ? `Scroll to the latest messages: ${unseen} new`
              : "Scroll to the latest messages"
          }
          className="glass-dense absolute left-1/2 z-20 flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full pr-3.5 pl-3 type-label text-foreground hover:bg-surface-raised max-md:right-3 max-md:left-auto max-md:h-10 max-md:min-w-10 max-md:translate-x-0 max-md:justify-center max-md:px-3"
          style={{ bottom: bottomSpace - 12 }}
        >
          <ArrowDown className="size-3.5 max-md:size-4" aria-hidden />
          <span className="max-md:hidden">Latest</span>
          {unseen > 0 && (
            <span
              className="rounded-full bg-chip px-1.5 font-semibold"
              data-numeric
            >
              {unseen} new
            </span>
          )}
        </button>
      )}
    </>
  )
}
