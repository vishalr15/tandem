import * as React from "react"
import { Check, ChevronRight, Clock, X } from "lucide-react"
import { cn } from "cn"

import { messageOf } from "@/lib/api"
import { inLine, outcomeOf } from "@/lib/approvals"
import { ago, countdown, timeOf } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import type { ApprovalStatus, ApprovalView } from "@/lib/types"
import { Attachments } from "@/components/room/attachments"
import { MessageMarkdown } from "@/components/room/markdown"
import { Button } from "@/components/ui/button"

/** The current time, read again every second while `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

const KIND_LABEL = { relay: "Message", ask: "Question", tool: "Tool", post: "Reply" } as const

/** Who asks whom, what is asked, what Allow does, and the two buttons' words, by kind. */
function wording(a: ApprovalView, now: number) {
  const agent = a.agent?.name ?? "your agent"
  switch (a.kind) {
    case "relay":
      return {
        who: `${a.requester?.name ?? "Someone"} → ${agent}`,
        quote: a.detail,
        code: "",
        note: `Allow hands this one message to ${agent}. Decline keeps it away from it.`,
        allow: "Allow",
        decline: "Decline",
      }
    case "ask":
      return {
        who: `${agent} asks you`,
        quote: a.title,
        code: a.detail,
        note: `${agent} waits for your answer before it goes on.`,
        allow: "Allow",
        decline: "Decline",
      }
    case "tool":
      return {
        who: `${agent} wants to run ${a.title}`,
        quote: "",
        code: a.detail,
        note: a.status === "pending" ? `${agent} waits. Answer within ${countdown(a.expiresAt, now)}.` : "",
        allow: "Allow",
        decline: "Decline",
      }
    case "post":
      return {
        who: `${agent} wants to post`,
        quote: a.detail,
        code: "",
        note:
          (a.reasons.length
            ? `It may contain ${a.reasons.join(", ")}. Nothing is posted until you say so.`
            : `You asked to see each reply of ${agent} before it is posted.`) +
          (a.status === "pending" ? ` It waits ${countdown(a.expiresAt, now)} more for your answer.` : ""),
        allow: "Post it",
        decline: "Don't post",
      }
  }
}

const OUTCOME_ICON = { allowed: Check, declined: X, expired: Clock, pending: Clock } as const

/** What a request shows in place of its buttons while an earlier one of its room waits. */
function Queued() {
  return (
    <p className="flex items-center gap-1.5 type-body-sm text-muted-foreground" role="status">
      <Clock className="size-4 shrink-0" aria-hidden />
      Next in line. Answer the request above first.
    </p>
  )
}

/** Quoted text longer than this starts folded in a compact card. */
const FOLD_CHARS = 240

/**
 * One request for the signed-in person's answer, or one they answered. Its kind pill is clay
 * only while it waits on them.
 */
export function ApprovalCard({
  approval,
  now,
  compact = false,
  showRoom = true,
  onDecided,
  dense = false,
  more = 0,
  onShowAll,
  queued = false,
  onDismiss,
}: {
  approval: ApprovalView
  now: number
  /** Fold long text, for a card in a side panel. */
  compact?: boolean
  /** Name the room the request came from. */
  showRoom?: boolean
  /** Called once the answer is recorded, with what became of the request and when. */
  onDecided?: (status: ApprovalStatus, at: number) => void
  /** An earlier request of the same room still waits: this one is answered after it. */
  queued?: boolean
  /** Takes a request that is no longer waiting out of view. */
  onDismiss?: () => void
  /** A small card for above the message box on a phone: two lines of what is asked, and the two buttons. */
  dense?: boolean
  /** On a small card: how many more requests wait behind this one. */
  more?: number
  /** On a small card: opens every waiting request in full. */
  onShowAll?: () => void
}) {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState("")
  const words = wording(approval, now)
  const long = words.quote.length + words.code.length > FOLD_CHARS
  const [open, setOpen] = React.useState(!compact || !long)
  const pending = approval.status === "pending"
  /** What is quoted is a room message: a reply the agent wrote, or one someone wrote to it. */
  const isMessage = approval.kind === "post" || approval.kind === "relay"
  const { members } = useRoom()
  const names = React.useMemo(() => new Set(members.map((m) => m.name.toLowerCase())), [members])
  const OutcomeIcon = OUTCOME_ICON[approval.status]
  const outcome = (
    <p className="flex items-start gap-1.5 type-body-sm text-muted-foreground" role="status">
      <OutcomeIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        {outcomeOf(approval)}
        {!dense && <span> · {ago(approval.decidedAt ?? approval.createdAt, now)}</span>}
      </span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="-my-1 shrink-0 rounded-md px-1.5 py-1 type-label font-medium text-foreground hover:bg-surface-raised"
        >
          Dismiss
        </button>
      )}
    </p>
  )

  async function decide(decision: "allow" | "decline") {
    setBusy(true)
    setError("")
    try {
      onDecided?.(await store.decide(approval.id, decision), Date.now())
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  if (dense) {
    // Two lines of it, without the marks that fence its code.
    const asked = (words.quote || words.code).replace(/```[\w-]*\n?/g, "")
    return (
      <section
        aria-label={`${KIND_LABEL[approval.kind]}: ${words.who}`}
        className="flex flex-col gap-2 rounded-xl bg-control p-2.5 ring-1 ring-line-strong"
      >
        <div className="flex min-w-0 items-center gap-2 type-label text-muted-foreground">
          <span
            className={cn(
              "shrink-0 rounded-full px-2 font-medium",
              pending ? "bg-request-tint text-request-text" : "bg-chip text-muted-foreground"
            )}
          >
            {KIND_LABEL[approval.kind]}
          </span>
          <span className="min-w-0 flex-1 truncate">
            {words.who}
            {approval.kind === "tool" && pending ? ` · ${countdown(approval.expiresAt, now)}` : ""}
            {showRoom && approval.room ? ` · #${approval.room.name}` : ""}
          </span>
          {onShowAll && (
            <button
              type="button"
              onClick={onShowAll}
              className="-my-2 flex shrink-0 items-center py-2 font-medium text-foreground"
            >
              {more > 0 ? `${more} more` : "Details"}
              <ChevronRight className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
        <button type="button" onClick={onShowAll} disabled={!onShowAll} className="text-left">
          <span
            className={cn(
              "line-clamp-2 wrap-anywhere text-foreground",
              words.quote ? "font-serif text-[15px] leading-[22px]" : "font-mono text-[12.5px] leading-5"
            )}
          >
            {asked}
          </span>
        </button>
        {!pending ? (
          outcome
        ) : queued ? (
          <Queued />
        ) : (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-10 flex-1"
              disabled={busy}
              onClick={() => void decide("decline")}
            >
              {words.decline}
            </Button>
            <Button type="button" className="h-10 flex-1" disabled={busy} onClick={() => void decide("allow")}>
              {words.allow}
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="type-body-sm text-destructive">
            {error}
          </p>
        )}
      </section>
    )
  }

  return (
    <section
      aria-label={`${KIND_LABEL[approval.kind]}: ${words.who}`}
      className="flex flex-col gap-2 rounded-xl bg-control p-3 ring-1 ring-line-strong"
    >
      <div className="flex min-w-0 items-center gap-2 type-label text-muted-foreground">
        <span
          className={cn(
            "shrink-0 rounded-full px-2 font-medium",
            pending ? "bg-request-tint text-request-text" : "bg-chip text-muted-foreground"
          )}
        >
          {KIND_LABEL[approval.kind]}
        </span>
        <span className="min-w-0 truncate">
          {words.who} · <time>{timeOf(approval.createdAt)}</time>
          {showRoom && approval.room ? ` · #${approval.room.name}` : ""}
        </span>
      </div>

      {words.quote && isMessage && (
        // A message shows as the room will show it, its code in blocks that copy.
        <div className={cn("min-w-0", !open && "max-h-[118px] overflow-hidden")}>
          <MessageMarkdown text={words.quote} names={names} reading />
        </div>
      )}
      {words.quote && !isMessage && (
        <q
          className={cn(
            "block font-serif text-[15px] leading-[23px] wrap-anywhere whitespace-pre-wrap text-foreground before:content-none after:content-none",
            !open && "line-clamp-5"
          )}
        >
          {words.quote}
        </q>
      )}
      {words.code && (open || !words.quote) && (
        <pre
          className={cn(
            "overflow-y-auto rounded-xl bg-code px-3 py-2.5 font-mono text-[12.5px] leading-5 wrap-anywhere whitespace-pre-wrap ring-1 ring-line-strong",
            open ? "max-h-64" : "max-h-24"
          )}
        >
          {words.code}
        </pre>
      )}
      {long && compact && (
        <button
          type="button"
          className="self-start type-label text-muted-foreground underline decoration-muted-foreground underline-offset-2 hover:text-foreground"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Show less" : "Show all"}
        </button>
      )}
      {open && approval.attachments.length > 0 && <Attachments files={approval.attachments} />}

      {!pending ? (
        outcome
      ) : queued ? (
        <Queued />
      ) : (
        <>
          {words.note && <p className="type-body-sm text-muted-foreground">{words.note}</p>}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={busy}
              onClick={() => void decide("decline")}
            >
              {words.decline}
            </Button>
            <Button type="button" className="flex-1" disabled={busy} onClick={() => void decide("allow")}>
              {words.allow}
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="type-body-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

/** How long a card shows the answer it was given before it leaves, and how long leaving takes. */
const OUTCOME_MS = 900
const LEAVE_MS = 280
/** How far each card of a stack sits right of and below the one in front of it, in px, and how many show. */
const STEP = 5
const DEPTH = 3

/** Keeps its content's height in step with what is inside it, moving there instead of jumping. */
function SmoothHeight({ children }: { children: React.ReactNode }) {
  const inner = React.useRef<HTMLDivElement>(null)
  const [height, setHeight] = React.useState<number>()
  React.useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const measure = () => setHeight(el.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    // Room on every side for a card that lifts away and for the stack's shadow; clicks pass through it.
    <div
      className="pointer-events-none -mx-3 -mt-6 -mb-4 overflow-hidden px-3 pt-6 pb-4 transition-[height] duration-300 ease-out motion-reduce:transition-none"
      style={{ height: height === undefined ? undefined : height + 40 }}
    >
      <div ref={inner} className="pointer-events-auto">
        {children}
      </div>
    </div>
  )
}

/** Folds its content closed, smoothly, once it is `gone`. */
function Fold({ gone, children }: { gone: boolean; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "grid transition-all duration-300 ease-out motion-reduce:transition-none",
        gone ? "-mb-2 grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"
      )}
    >
      {/* A pixel of room keeps the content's outline from being cut. */}
      <div className="-m-px min-h-0 overflow-hidden p-px">{children}</div>
    </div>
  )
}

/**
 * The requests the signed-in person has to answer, the open room's first. A room's requests
 * are answered in the order they were made, and show as a stack of cards: the first one in
 * front with the buttons, the rest behind it, each a step down and to the right. An answered
 * card shows its outcome for a moment, lifts away, and the next comes forward. "Show all"
 * lays every card out in full. One that ended by itself (it ran out of time, or its agent
 * took it back) stays as a line under the stack until dismissed.
 */
export function RequestList({
  compact = true,
  heading,
  className,
  first = false,
  onShowAll,
}: {
  compact?: boolean
  /** Shown above the cards while there are any. */
  heading?: React.ReactNode
  className?: string
  /** Show one request only, as a small card that leads to the rest: for a phone, above the message box. */
  first?: boolean
  /** With `first`: opens every waiting request in full. */
  onShowAll?: () => void
}) {
  const { approvals, ended, roomId } = useRoom()
  const now = useNow(approvals.some((a) => a.kind === "tool" || a.kind === "post"))
  /** Requests answered here, shown with their outcome, and those of them on their way out. */
  const [recent, setRecent] = React.useState<ApprovalView[]>([])
  const [leaving, setLeaving] = React.useState<string[]>([])
  /** Every request laid out in full, in place of the stack. */
  const [spread, setSpread] = React.useState(false)

  const answered = (a: ApprovalView, status: ApprovalStatus, at: number) => {
    const shown: ApprovalView = { ...a, status, decidedAt: at }
    // An answer that came too late is no answer: the card stays to say what happened instead.
    if (status !== "allowed" && status !== "declined") {
      store.noteEnded([shown])
      return
    }
    setRecent((list) => [...list.filter((r) => r.id !== a.id), shown])
    setTimeout(() => setLeaving((ids) => [...ids, a.id]), OUTCOME_MS)
    setTimeout(() => {
      setRecent((list) => list.filter((r) => r.id !== a.id))
      setLeaving((ids) => ids.filter((id) => id !== a.id))
    }, OUTCOME_MS + LEAVE_MS)
  }

  /** Takes a request that ended by itself out of view once its line or card has folded closed. */
  const dismiss = (id: string) => {
    setLeaving((ids) => [...ids, id])
    setTimeout(() => {
      store.dismissEnded(id)
      setLeaving((ids) => ids.filter((x) => x !== id))
    }, LEAVE_MS)
  }

  const settled = [...recent, ...ended.filter((e) => !recent.some((r) => r.id === e.id))]
  const { ordered, queued } = inLine([...approvals.filter((a) => !settled.some((r) => r.id === a.id)), ...settled], roomId)
  if (ordered.length === 0) return null
  const isOver = (a: ApprovalView) => ended.some((e) => e.id === a.id)

  if (first) {
    // The one to answer now, when there is one; a card that only reports an outcome otherwise.
    const a = ordered.find((r) => r.status === "pending" && !queued.has(r.id)) ?? ordered[0]!
    return (
      <section aria-label="Requests waiting for your OK" className={className}>
        <ApprovalCard
          key={a.id}
          approval={a}
          now={now}
          dense
          more={ordered.length - 1}
          showRoom={a.room?.id !== roomId}
          onShowAll={onShowAll}
          onDecided={(status, at) => answered(a, status, at)}
          onDismiss={isOver(a) ? () => store.dismissEnded(a.id) : undefined}
        />
      </section>
    )
  }

  const card = (a: ApprovalView) => (
    <ApprovalCard
      approval={a}
      now={now}
      compact={compact}
      showRoom={a.room?.id !== roomId}
      queued={queued.has(a.id)}
      onDecided={(status, at) => answered(a, status, at)}
      onDismiss={isOver(a) ? () => dismiss(a.id) : undefined}
    />
  )

  // Each room's requests are a stack of their own: its first one in front, the rest behind it.
  const stacks: ApprovalView[][] = []
  for (const a of ordered) {
    const last = stacks.at(-1)
    if (last && (last[0]!.room?.id ?? "") === (a.room?.id ?? "")) last.push(a)
    else stacks.push([a])
  }
  const isStackable = stacks.some((requests) => requests.filter((a) => !isOver(a)).length > 1)

  return (
    <section aria-label="Requests waiting for your OK" className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between gap-2">
        {heading}
        {isStackable && (
          <button
            type="button"
            aria-expanded={spread}
            onClick={() => setSpread((v) => !v)}
            className="relative z-10 shrink-0 type-label font-medium text-muted-foreground hover:text-foreground"
          >
            {spread ? "Stack them" : "Show all"}
          </button>
        )}
      </div>
      {spread
        ? ordered.map((a) => (
            <Fold key={a.id} gone={leaving.includes(a.id)}>
              {card(a)}
            </Fold>
          ))
        : stacks.map((requests) => {
            const over = requests.filter(isOver)
            const waiting = requests.filter((a) => !isOver(a))
            const out = waiting.filter((a) => leaving.includes(a.id))
            const stay = waiting.filter((a) => !leaving.includes(a.id))
            const front = stay[0]
            const behind = Math.max(0, stay.length - 1)
            const depth = Math.min(behind, DEPTH)
            return (
              <React.Fragment key={requests[0]!.room?.id ?? "none"}>
                {waiting.length > 0 && (
                  <SmoothHeight>
                    <div
                      className="relative transition-[padding] duration-300 ease-out motion-reduce:transition-none"
                      style={{ paddingRight: depth * STEP, paddingBottom: depth * STEP }}
                    >
                      {/* The requests behind the first: cards of its size, each a step down and to the right. */}
                      {Array.from({ length: DEPTH }, (_, i) => DEPTH - i).map((layer) => (
                        <div
                          key={layer}
                          aria-hidden
                          className={cn("deck-layer", layer === depth && "deck-layer-last")}
                          style={{
                            right: depth * STEP,
                            bottom: depth * STEP,
                            transform: `translate(${Math.min(layer, depth) * STEP}px, ${Math.min(layer, depth) * STEP}px)`,
                            opacity: front && layer <= depth ? 1 : 0,
                          }}
                        />
                      ))}
                      {front && (
                        <div key={front.id} className="deck-front">
                          {card(front)}
                        </div>
                      )}
                      {out.map((a) => (
                        <div key={a.id} className="deck-leave" style={{ right: depth * STEP }}>
                          {card(a)}
                        </div>
                      ))}
                    </div>
                  </SmoothHeight>
                )}
                {behind > 0 && (
                  <button
                    type="button"
                    onClick={() => setSpread(true)}
                    className="relative z-10 self-center type-label font-normal text-muted-foreground hover:text-foreground"
                  >
                    {behind} more behind this one
                  </button>
                )}
                {over.map((a) => (
                  <Fold key={a.id} gone={leaving.includes(a.id)}>
                    <Ended approval={a} onDismiss={() => dismiss(a.id)} />
                  </Fold>
                ))}
              </React.Fragment>
            )
          })}
    </section>
  )
}

/** One line for a request that ended by itself: what it was and what became of it, until it is dismissed. */
function Ended({ approval, onDismiss }: { approval: ApprovalView; onDismiss: () => void }) {
  const what = approval.kind === "tool" || approval.kind === "ask" ? approval.title : KIND_LABEL[approval.kind]
  return (
    <p className="flex items-start gap-2 rounded-xl bg-control px-3 py-2 type-label font-normal text-muted-foreground ring-1 ring-line-strong" role="status">
      <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-foreground">{what}</span> · {outcomeOf(approval)}
      </span>
      <button type="button" onClick={onDismiss} className="-my-0.5 shrink-0 rounded-md px-1 py-0.5 font-medium text-foreground hover:bg-surface-raised">
        Dismiss
      </button>
    </p>
  )
}
