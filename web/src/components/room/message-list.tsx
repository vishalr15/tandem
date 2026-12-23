import * as React from "react"
import { ArrowDown } from "lucide-react"
import { cn } from "cn"

import { identityKey } from "@/lib/identity"
import { store, useRoom } from "@/lib/store"
import type { Member } from "@/lib/types"
import { MemberAvatar } from "@/components/room/member-avatar"
import { MessageBubble } from "@/components/room/message-bubble"
import { Button } from "@/components/ui/button"

const NEAR_BOTTOM_PX = 80
/** Messages from one sender this close together are shown as one group. */
const GROUP_WITHIN_MS = 5 * 60 * 1000

/** An agent at work on a reply: its avatar and three dots, on its owner's side. */
function TypingRow({ agent, right }: { agent: Member; right: boolean }) {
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
          is replying
        </span>
        <div
          className="flex h-6 items-center gap-1"
          role="img"
          aria-label={`${agent.name} is replying`}
        >
          <span className="typing-dot" />
          <span className="typing-dot [animation-delay:0.15s]" />
          <span className="typing-dot [animation-delay:0.3s]" />
        </div>
      </div>
    </div>
  )
}

/**
 * The room's messages, scrolling under the room header and the message box. It follows new
 * ones while the reader is at the end, and stays put otherwise.
 */
export function MessageList({ bottomSpace }: { bottomSpace: number }) {
  const {
    messages,
    members,
    hasOlder,
    arrivals,
    lastArrivalMine,
    typing,
    roomId,
    me,
  } = useRoom()
  const box = React.useRef<HTMLDivElement>(null)
  const content = React.useRef<HTMLDivElement>(null)
  const nearBottom = React.useRef(true)
  const seenArrivals = React.useRef(0)
  const olderFromBottom = React.useRef<number | null>(null)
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
  const typingAgents = typing
    .map((id) => byId.get(id))
    .filter((m): m is Member => !!m)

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

  async function showEarlier() {
    const el = box.current
    if (el) olderFromBottom.current = el.scrollHeight - el.scrollTop
    await store.loadOlder().catch(() => {
      olderFromBottom.current = null
    })
  }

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
          if (nearBottom.current) {
            setSeenId(messages[messages.length - 1]?.id ?? 0)
            markRead()
          }
        }}
      >
        <div
          ref={content}
          className="flex min-h-full flex-col px-4 pt-[calc(76px+env(safe-area-inset-top))] md:px-8 md:pt-[72px]"
        >
          {hasOlder && (
            <Button
              variant="outline"
              size="sm"
              className="self-center"
              onClick={() => void showEarlier()}
            >
              Show earlier messages
            </Button>
          )}
          {messages.length === 0 && (
            <div className="m-auto max-w-sm px-6 text-center">
              <p className="type-title">No messages yet</p>
              <p className="mt-1 type-body-sm text-muted-foreground">
                Say hello, or type @ to tag a person or an agent.
              </p>
            </div>
          )}
          <div className="mt-auto" />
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
                first={i === 0}
                sender={m.sender ? byId.get(m.sender.id) : undefined}
                mine={!!m.sender && m.sender.id === me?.id}
                right={
                  !!m.sender &&
                  !!me &&
                  (m.sender.id === me.id || m.sender.ownerId === me.id)
                }
              />
            )
          })}
          {typingAgents.map((agent) => (
            <TypingRow
              key={agent.id}
              agent={agent}
              right={agent.ownerId === me?.id}
            />
          ))}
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
