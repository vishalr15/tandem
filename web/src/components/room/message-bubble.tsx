import * as React from "react"
import {
  Check,
  Clock,
  Copy,
  CornerDownRight,
  Hourglass,
  Info,
  Paperclip,
  Reply,
  X,
} from "lucide-react"
import { cn } from "cn"

import { computerOf, timeOf } from "@/lib/format"
import { identityKey } from "@/lib/identity"
import { store } from "@/lib/store"
import type { ActivityView, Member, MessageView, Relay, ReplyPreview } from "@/lib/types"
import { Attachments } from "@/components/room/attachments"
import { MessageMarkdown } from "@/components/room/markdown"
import { MemberAvatar } from "@/components/room/member-avatar"

/** How long a message stays marked after it was brought into view, in step with the stylesheet. */
const FLASH_MS = 1800

/** Brings a message into view and marks what it says for a moment. Does nothing for one not loaded. */
export function showMessage(id: number) {
  const el = document.getElementById(`message-${id}`)
  if (!el) return
  el.scrollIntoView({ behavior: "smooth", block: "center" })
  // Marked again from the start when it is asked for twice in a row.
  delete el.dataset.flash
  void el.offsetWidth
  el.dataset.flash = "true"
  setTimeout(() => delete el.dataset.flash, FLASH_MS)
}

/** The message a reply answers, quoted above it in a quiet chip. */
function Quote({ quote }: { quote: ReplyPreview }) {
  const files = quote.files
    ? ` · ${quote.files === 1 ? "1 file" : `${quote.files} files`}`
    : ""
  return (
    <button
      type="button"
      onClick={(e) => {
        showMessage(quote.id)
        // A click with the pointer leaves no focus ring on the chip; the keyboard keeps its place.
        if (e.detail > 0) e.currentTarget.blur()
      }}
      className="flex max-w-xl min-w-0 items-start gap-1.5 rounded-md bg-control px-2 py-1 text-left type-label font-normal text-muted-foreground ring-1 ring-border transition-colors hover:bg-surface-raised"
      aria-label={`Answers ${quote.senderName}: ${quote.text}`}
    >
      <CornerDownRight className="mt-px size-3.5 shrink-0" aria-hidden />
      <span className="line-clamp-2 min-w-0">
        <span className="font-medium text-foreground">{quote.senderName}</span>{" "}
        <span className="wrap-anywhere">
          {quote.text || "(files)"}
          {files}
        </span>
      </span>
    </button>
  )
}

/**
 * Where the hand-over of a message to an agent stands, and what the agent is doing about it:
 * working on it, or busy with other work on its owner's computer. `isReaders` is true for the
 * reader's own agent.
 */
function RelayLine({ relay, work, isReaders }: { relay: Relay; work?: ActivityView; isReaders: boolean }) {
  const allowed = relay.approved ? `${relay.ownerName} allowed it · ` : ""
  const where = computerOf(relay.ownerName, isReaders)
  const whom = isReaders ? "you" : relay.ownerName
  // A follow-up has no tag: its agent got it because it had just spoken to the writer.
  const how = relay.followUp ? " as a follow-up" : ""
  const stands = {
    held: `Waiting for ${relay.ownerName} to allow this for ${relay.agentName}`,
    ready: `${allowed}queued for ${relay.agentName}${how}`,
    delivered: `${allowed}${relay.agentName} received it${how}`,
    declined: `${relay.ownerName} declined this for ${relay.agentName}`,
    expired: `${relay.ownerName} did not answer in time for ${relay.agentName}`,
  }[relay.status]
  const text =
    work?.kind === "message"
      ? `${allowed}${relay.agentName} is working on this${work.waiting ? `, and waits for ${whom} on ${where}` : ""}`
      : work?.kind === "busy"
        ? `${stands} · ${work.waiting ? `it waits for ${whom} on ${where}` : `it is busy with other work on ${where}`}`
        : stands
  const Icon = work
    ? Hourglass
    : relay.status === "delivered"
      ? Check
      : relay.status === "declined" || relay.status === "expired"
        ? X
        : Clock
  return (
    <div className="flex items-center gap-1 type-label font-normal text-muted-foreground">
      <Icon className="size-3 shrink-0" aria-hidden />
      <span>{text}</span>
    </div>
  )
}

/** A line the room itself wrote, such as who approved a request. One `after` another sits close to it. */
function SystemLine({ text, after }: { text: string; after: boolean }) {
  const lower = text.toLowerCase()
  const Icon = / is waiting for .* to approve:/.test(lower)
    ? Hourglass
    : / (approved|allowed) /.test(lower)
      ? Check
      : / declined /.test(lower)
        ? X
        : /did not answer/.test(lower)
          ? Clock
          : Info
  return (
    <p
      className={cn(
        "px-6 text-center type-label font-normal text-balance wrap-anywhere text-muted-foreground max-md:px-2",
        after ? "mt-2" : "mt-[22px] max-md:mt-4"
      )}
    >
      <Icon className="mr-1.5 inline size-3.5 align-[-2.5px]" aria-hidden />
      {text}
    </p>
  )
}

/**
 * One message as a bubble of limited width. Others and their agents sit on the left with their
 * avatar; the reader's own messages sit on the right with no avatar, and the reader's agents on
 * the right with theirs. A person's text is a filled bubble in Inter; an agent's is an outlined
 * card in the Source Serif reading face. On a phone a bubble may take nearly the whole width,
 * and a tap on it shows Reply and Copy under it.
 */
export function MessageBubble({
  message,
  names,
  continues = false,
  afterLine = false,
  first = false,
  sender,
  activity,
  heldUp,
  readerName,
  mine = false,
  right = false,
}: {
  message: MessageView
  /** What each agent is doing in the room, by agent id. */
  activity?: Record<string, ActivityView>
  /** For each agent, the newest message it was handed and has not spoken after. */
  heldUp?: Map<string, number>
  /** The signed-in person's name. */
  readerName?: string
  /** Lower-cased names of the room's members. */
  names: Set<string>
  /** True when the message before it is from the same sender, moments earlier. */
  continues?: boolean
  /** The message before it is a line of the room's own. */
  afterLine?: boolean
  /** The first message shown, which needs no space above it. */
  first?: boolean
  /** The sender as the room lists them, for a photo and presence. */
  sender?: Member
  /** The reader wrote it. */
  mine?: boolean
  /** It sits on the right: the reader or one of the reader's agents wrote it. */
  right?: boolean
}) {
  /** On a phone, a tap on the message shows what can be done with it, under it. */
  const [acting, setActing] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const self = React.useRef<HTMLElement>(null)
  React.useEffect(() => {
    if (!acting) return
    const away = (e: Event) => {
      if (!self.current?.contains(e.target as Node)) setActing(false)
    }
    document.addEventListener("pointerdown", away)
    return () => document.removeEventListener("pointerdown", away)
  }, [acting])

  const from = message.sender
  if (!from) return <SystemLine text={message.text} after={afterLine} />
  const agent = from.kind === "agent"
  const avatarUrl = sender?.avatarUrl ?? from.avatarUrl ?? null
  // What the writer's own agent is handed without a tag is not said: it may well stay quiet.
  const relays = message.relays.filter((r) => r.addressed || r.followUp)
  /** What an agent this message was handed to is doing about it, when the room knows. */
  const workOf = (relay: Relay): ActivityView | undefined => {
    const work = activity?.[relay.agentId]
    if (!work || (relay.status !== "ready" && relay.status !== "delivered")) return undefined
    if (work.kind === "message") return work.messageId === message.id ? work : undefined
    // Other work keeps the agent from the newest message it was handed: that one says so.
    return heldUp?.get(relay.agentId) === message.id ? work : undefined
  }
  const hasText = message.text.trim().length > 0
  const run = continues && !message.replyTo
  const tapped = (e: React.MouseEvent) => {
    // A tap on something that acts by itself, or one that ends a text selection, is not for the message.
    if ((e.target as HTMLElement).closest("a, button, pre, img, video, input, summary")) return
    if (window.getSelection()?.toString()) return
    setActing((v) => !v)
  }
  const copy = () => {
    void navigator.clipboard?.writeText(message.text).then(() => {
      setCopied(true)
      setTimeout(() => {
        setCopied(false)
        setActing(false)
      }, 900)
    })
  }
  const stamp = (
    <time dateTime={new Date(message.createdAt).toISOString()}>{timeOf(message.createdAt)}</time>
  )

  return (
    <article
      ref={self}
      id={`message-${message.id}`}
      className={cn(
        "group relative flex max-w-[min(640px,85%)] scroll-mt-20 gap-3 max-md:max-w-[94%] max-md:gap-2",
        first ? "" : run ? "mt-1.5" : "mt-[22px] max-md:mt-4",
        right && "flex-row-reverse self-end"
      )}
    >
      {!mine && (
        <div className="w-[30px] shrink-0">
          {run ? (
            <time
              dateTime={new Date(message.createdAt).toISOString()}
              className={cn("hidden pt-1 text-[10px] text-muted-foreground group-hover:block", right && "text-right")}
            >
              {timeOf(message.createdAt).replace(/^.* /, "")}
            </time>
          ) : (
            <MemberAvatar name={from.name} kind={from.kind} avatarUrl={avatarUrl} identity={identityKey(from)} />
          )}
        </div>
      )}
      <div className={cn("flex min-w-0 flex-col gap-1", right && "items-end")}>
        <header
          className={cn(
            "flex flex-wrap items-baseline gap-x-2 gap-y-0.5 type-label font-normal text-muted-foreground",
            right && "flex-row-reverse",
            (run || mine) && "sr-only"
          )}
        >
          <span className="text-[13px] font-semibold text-foreground">{from.name}</span>
          {agent && <span>{right ? "Your agent" : `${from.ownerName}'s agent`}</span>}
          {stamp}
        </header>
        {message.replyTo && <Quote quote={message.replyTo} />}
        {hasText && (
          <div
            onClick={tapped}
            className={cn(
              "flash-target w-fit max-w-full min-w-0 rounded-2xl text-foreground",
              agent
                ? "bg-control px-3.5 py-2.5 ring-1 ring-line-strong"
                : cn("px-3.5 py-[9px]", mine ? "bg-mine" : "bg-surface-raised")
            )}
          >
            <MessageMarkdown text={message.text} names={names} reading={agent} />
          </div>
        )}
        {message.attachments.length > 0 && (
          // With no text, the files are what a reply's quote points at.
          <div className={cn("max-w-full min-w-0 rounded-xl", !hasText && "flash-target")}>
            <Attachments files={message.attachments} alignEnd={right} />
          </div>
        )}
        {!hasText && message.attachments.length === 0 && (
          <span className="flex items-center gap-1 type-label font-normal text-muted-foreground">
            <Paperclip className="size-3" /> (empty message)
          </span>
        )}
        {mine && <span aria-hidden className="type-label font-normal text-muted-foreground">{stamp}</span>}
        {relays.map((relay) => (
          <RelayLine
            key={relay.agentId}
            relay={relay}
            work={workOf(relay)}
            isReaders={!!readerName && relay.ownerName === readerName}
          />
        ))}
        {acting && (
          <div className="flex gap-1.5 md:hidden">
            <button
              type="button"
              onClick={() => {
                store.replyTo(message)
                setActing(false)
              }}
              className="flex h-9 items-center gap-1.5 rounded-full bg-control px-3.5 type-label font-medium text-foreground ring-1 ring-line-strong"
            >
              <Reply className="size-3.5" aria-hidden /> Reply
            </button>
            {hasText && (
              <button
                type="button"
                onClick={copy}
                className="flex h-9 items-center gap-1.5 rounded-full bg-control px-3.5 type-label font-medium text-foreground ring-1 ring-line-strong"
              >
                {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                {copied ? "Copied" : "Copy"}
              </button>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => store.replyTo(message)}
        aria-label={`Reply to ${from.name}`}
        title="Reply"
        className={cn(
          "glass-dense absolute -top-3 flex size-7 items-center justify-center rounded-lg text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:top-0 pointer-coarse:size-9 pointer-coarse:border-0 pointer-coarse:bg-transparent pointer-coarse:opacity-60 pointer-coarse:shadow-none pointer-coarse:backdrop-blur-none",
          // On a phone the message's width is for its text: Reply shows under a message that is tapped.
          "max-md:sr-only",
          // It sits on the side away from the avatar and name.
          right ? "-left-9" : "-right-9"
        )}
      >
        <Reply className="size-3.5" />
      </button>
    </article>
  )
}
