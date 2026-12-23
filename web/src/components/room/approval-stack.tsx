import * as React from "react"
import { Check, ChevronRight, Clock, X } from "lucide-react"
import { cn } from "cn"

import { messageOf } from "@/lib/api"
import { ago, countdown, timeOf } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import type { ApprovalView } from "@/lib/types"
import { Attachments } from "@/components/room/attachments"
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
        note: a.reasons.length
          ? `It may contain ${a.reasons.join(", ")}. Nothing is posted until you say so.`
          : `You asked to see each reply of ${agent} before it is posted.`,
        allow: "Post it",
        decline: "Don't post",
      }
  }
}

const OUTCOME = {
  allowed: { label: "Allowed", icon: Check, tone: "text-muted-foreground" },
  declined: { label: "Declined", icon: X, tone: "text-muted-foreground" },
  expired: { label: "Not answered in time", icon: Clock, tone: "text-muted-foreground" },
  pending: { label: "Waiting", icon: Clock, tone: "text-muted-foreground" },
} as const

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
}: {
  approval: ApprovalView
  now: number
  /** Fold long text, for a card in a side panel. */
  compact?: boolean
  /** Name the room the request came from. */
  showRoom?: boolean
  /** Called once the answer is recorded, with when it was given. */
  onDecided?: (decision: "allow" | "decline", at: number) => void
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
  const outcome = OUTCOME[approval.status]

  async function decide(decision: "allow" | "decline") {
    setBusy(true)
    setError("")
    try {
      await store.decide(approval.id, decision)
      onDecided?.(decision, Date.now())
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  if (dense) {
    const asked = words.quote || words.code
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
        {pending ? (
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
        ) : (
          <p className={cn("flex items-center gap-1.5 type-body-sm", outcome.tone)} role="status">
            <outcome.icon className="size-4 shrink-0" aria-hidden />
            {outcome.label}
          </p>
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

      {words.quote && (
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

      {pending ? (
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
      ) : (
        <p className={cn("flex items-center gap-1.5 type-body-sm", outcome.tone)} role="status">
          <outcome.icon className="size-4 shrink-0" aria-hidden />
          <span>
            {outcome.label}
            <span className="text-muted-foreground"> · {ago(approval.decidedAt ?? approval.createdAt, now)}</span>
          </span>
        </p>
      )}
      {error && (
        <p role="alert" className="type-body-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

/** How long a card stays to show the answer it was given. */
const OUTCOME_MS = 2000

/**
 * The requests waiting on the signed-in person, those from the open room first. A card that
 * was just answered stays for a moment with its outcome, then leaves.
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
  /** Show the first request only, as a small card that leads to the rest: for a phone, above the message box. */
  first?: boolean
  /** With `first`: opens every waiting request in full. */
  onShowAll?: () => void
}) {
  const { approvals, roomId } = useRoom()
  const now = useNow(approvals.some((a) => a.kind === "tool"))
  const [recent, setRecent] = React.useState<ApprovalView[]>([])

  const answered = (a: ApprovalView, decision: "allow" | "decline", at: number) => {
    const shown: ApprovalView = { ...a, status: decision === "allow" ? "allowed" : "declined", decidedAt: at }
    setRecent((list) => [...list.filter((r) => r.id !== a.id), shown])
    setTimeout(() => setRecent((list) => list.filter((r) => r.id !== a.id)), OUTCOME_MS)
  }

  const waiting = approvals.filter((a) => !recent.some((r) => r.id === a.id))
  const here = waiting.filter((a) => a.room?.id === roomId)
  const elsewhere = waiting.filter((a) => a.room?.id !== roomId)
  const list = [...recent, ...here, ...elsewhere]
  if (list.length === 0) return null

  if (first) {
    const a = list[0]!
    return (
      <section aria-label="Requests waiting for your OK" className={className}>
        <ApprovalCard
          key={a.id}
          approval={a}
          now={now}
          dense
          more={list.length - 1}
          showRoom={a.room?.id !== roomId}
          onShowAll={onShowAll}
          onDecided={(d, at) => answered(a, d, at)}
        />
      </section>
    )
  }

  return (
    <section aria-label="Requests waiting for your OK" className={cn("flex flex-col gap-2", className)}>
      {heading}
      {list.map((a) => (
        <ApprovalCard
          key={a.id}
          approval={a}
          now={now}
          compact={compact}
          showRoom={a.room?.id !== roomId}
          onDecided={(d, at) => answered(a, d, at)}
        />
      ))}
    </section>
  )
}
