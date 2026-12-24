import * as React from "react"
import { ArrowUp, AtSign, Code, CornerDownRight, FileText, Loader2, Paperclip, ShieldCheck, X } from "lucide-react"
import { cn } from "cn"

import { messageOf } from "@/lib/api"
import { ACCEPT_ATTRIBUTE, MAX_FILES_PER_MESSAGE, namedPaste, refusalFor } from "@/lib/files"
import { sizeOf } from "@/lib/format"
import { identityKey } from "@/lib/identity"
import { store, useRoom } from "@/lib/store"
import type { FileView, Member } from "@/lib/types"
import { ApprovalModePicker } from "@/components/room/approval-mode"
import { CodeSnippetDialog, fenced, SnippetCard, type CodeSnippet } from "@/components/room/code-snippet"
import { MemberAvatar } from "@/components/room/member-avatar"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

const MAX_HEIGHT_PX = 200
const PICKER_ROWS = 8
/** A "/" or "@" at the start of a word, and what has been typed after it so far. */
const TRIGGER = /(^|\s)([/@])([A-Za-z0-9_-]{0,30})$/

interface Picker {
  /** Where the "/" or "@" sits in the text. */
  start: number
  query: string
}

/** A file on its way into a message: uploading, uploaded, or refused by the server. */
export interface PendingFile {
  key: string
  name: string
  size: number
  isImage: boolean
  /** A local picture of an image, until the message is sent. */
  preview: string | null
  progress: number
  file: FileView | null
  error: string
}

/** The files waiting to go with the next message. Each starts uploading as soon as it is added. */
export function usePendingFiles() {
  const [items, setItems] = React.useState<PendingFile[]>([])
  const [notice, setNotice] = React.useState("")
  const itemsRef = React.useRef(items)
  React.useEffect(() => {
    itemsRef.current = items
  }, [items])

  const update = (key: string, patch: Partial<PendingFile>) =>
    setItems((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)))

  const add = React.useCallback((files: File[]) => {
    const refusals: string[] = []
    const room = MAX_FILES_PER_MESSAGE - itemsRef.current.length
    const accepted: File[] = []
    for (const f of files) {
      const why = refusalFor(f)
      if (why) refusals.push(why)
      else if (accepted.length < room) accepted.push(f)
      else refusals.push(`A message takes at most ${MAX_FILES_PER_MESSAGE} files.`)
    }
    setNotice([...new Set(refusals)].join(" "))
    for (const f of accepted) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`
      const isImage = f.type.startsWith("image/")
      const item: PendingFile = {
        key,
        name: f.name,
        size: f.size,
        isImage,
        preview: isImage ? URL.createObjectURL(f) : null,
        progress: 0,
        file: null,
        error: "",
      }
      setItems((list) => [...list, item])
      store
        .uploadFile(f, (fraction) => update(key, { progress: fraction }))
        .then(
          (file) => update(key, { file, progress: 1 }),
          (err) => update(key, { error: messageOf(err) })
        )
    }
  }, [])

  const remove = React.useCallback((key: string) => {
    setItems((list) => {
      const gone = list.find((p) => p.key === key)
      if (gone?.preview) URL.revokeObjectURL(gone.preview)
      return list.filter((p) => p.key !== key)
    })
  }, [])

  const clear = React.useCallback(() => {
    setItems((list) => {
      for (const p of list) if (p.preview) URL.revokeObjectURL(p.preview)
      return []
    })
    setNotice("")
  }, [])

  return { items, add, remove, clear, notice, setNotice }
}

/** The member list shown while tagging: names that start with what was typed first, then names that contain it. */
function matching(members: Member[], meId: string | undefined, query: string): Member[] {
  const q = query.toLowerCase()
  const others = members.filter((m) => m.id !== meId)
  const starts = others.filter((m) => m.name.toLowerCase().startsWith(q))
  const contains = others.filter((m) => !starts.includes(m) && m.name.toLowerCase().includes(q))
  return [...starts, ...contains].slice(0, PICKER_ROWS)
}

/** The room's one rule, shown at the top of the message box until the person closes it, or auto mode sets it aside. */
function RuleNote() {
  return (
    <div className="rule-note mb-2 flex items-start gap-2 border-b pb-2 type-body-sm text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 max-md:hidden">
        Anyone here can talk to your agent. Before it shares your code, files or anything about you with someone else,
        it asks for your OK.
      </p>
      <p className="min-w-0 flex-1 md:hidden">
        Anyone here can talk to your agent. It asks for your OK before it shares anything of yours.
      </p>
      <button
        type="button"
        onClick={() => store.dismissBanner()}
        className="shrink-0 rounded-md px-1.5 type-label text-foreground underline decoration-muted-foreground underline-offset-2 hover:decoration-foreground max-md:py-2"
      >
        Got it
      </button>
    </div>
  )
}

function PendingChip({ item, onRemove }: { item: PendingFile; onRemove: () => void }) {
  const uploading = !item.file && !item.error
  return (
    <div
      className={cn(
        "relative flex items-center gap-2 rounded-lg bg-control p-1 pr-7 type-label font-normal ring-1 ring-line-strong",
        item.error && "ring-destructive/60"
      )}
      title={item.error || item.name}
    >
      {item.preview ? (
        <img src={item.preview} alt="" className="size-10 rounded-md object-cover" />
      ) : (
        <span className="flex size-10 items-center justify-center rounded-md bg-chip text-muted-foreground">
          <FileText className="size-4" />
        </span>
      )}
      <span className="flex max-w-40 min-w-0 flex-col">
        <span className="truncate font-medium">{item.name}</span>
        <span className={cn("text-muted-foreground", item.error && "text-destructive")}>
          {item.error ? "Not uploaded" : uploading ? `Uploading ${Math.round(item.progress * 100)}%` : sizeOf(item.size)}
        </span>
      </span>
      {uploading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden />}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${item.name}`}
        className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-raised hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </div>
  )
}

/** One button of the message box's toolbar. It keeps the caret in the box when pressed. */
function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          className="text-muted-foreground hover:text-foreground"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** The message box. "/" or "@" opens a list of the room's people and agents to tag; files ride along. */
export function Composer({
  pending,
  top,
}: {
  pending: ReturnType<typeof usePendingFiles>
  /** Shown at the top of the box, such as requests pinned there on a phone. */
  top?: React.ReactNode
}) {
  const { members, me, replyingTo, room, bannerDismissed } = useRoom()
  const [text, setText] = React.useState("")
  const [error, setError] = React.useState("")
  const [sending, setSending] = React.useState(false)
  const [picker, setPicker] = React.useState<Picker | null>(null)
  const [active, setActive] = React.useState(0)
  /** A list the person closed with Escape stays closed until they start another tag. */
  const dismissedAt = React.useRef<number | null>(null)
  const input = React.useRef<HTMLTextAreaElement>(null)
  const fileInput = React.useRef<HTMLInputElement>(null)
  /** Where the caret goes once the box shows text set from code, and whether a tag is read there. */
  const pendingCaret = React.useRef<{ at: number; read: boolean } | null>(null)
  const options = picker ? matching(members, me?.id, picker.query) : []
  const isOpen = picker !== null && options.length > 0
  const uploading = pending.items.some((p) => !p.file && !p.error)
  const ready = pending.items.filter((p) => p.file)
  const [snippets, setSnippets] = React.useState<CodeSnippet[]>([])
  /** The code editor: closed, or open on a new snippet (null) or one being changed. */
  const [editor, setEditor] = React.useState<{ snippet: CodeSnippet | null; key: number } | null>(null)
  const editorKey = React.useRef(0)
  const canSend = !sending && !uploading && (text.trim().length > 0 || ready.length > 0 || snippets.length > 0)

  // Grows with the text up to a few lines.
  React.useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight + 2, MAX_HEIGHT_PX)}px`
  }, [text])

  /** Opens, narrows or closes the list from the text before the caret. */
  const readTrigger = React.useCallback((value: string, caret: number) => {
    const found = TRIGGER.exec(value.slice(0, caret))
    if (!found) {
      dismissedAt.current = null
      setPicker(null)
      return
    }
    const start = caret - found[3]!.length - 1
    if (dismissedAt.current === start) return
    dismissedAt.current = null
    setPicker((was) => {
      if (was?.start !== start) setActive(0)
      return { start, query: found[3]! }
    })
  }, [])

  // Text set from code is in the box once React has committed it: the caret goes where it was asked.
  React.useLayoutEffect(() => {
    const el = input.current
    const pending = pendingCaret.current
    if (!el || !pending) return
    pendingCaret.current = null
    el.focus()
    el.setSelectionRange(pending.at, pending.at)
    if (pending.read) readTrigger(el.value, pending.at)
  }, [text, readTrigger])

  /** Puts text at the caret and leaves the caret `caretBack` characters before its end. */
  const insertAtCaret = React.useCallback((insert: string, caretBack = 0) => {
    const el = input.current
    if (!el) return
    const before = el.value.slice(0, el.selectionStart)
    const after = el.value.slice(el.selectionEnd)
    pendingCaret.current = { at: before.length + insert.length - caretBack, read: true }
    setText(`${before}${insert}${after}`)
  }, [])

  /** Puts @name in place of the tag being typed, or at the caret when no tag is being typed. */
  const insertMention = React.useCallback((name: string, replaceFrom?: number) => {
    const el = input.current
    if (!el) return
    const caretAt = el.selectionStart
    const from = replaceFrom ?? caretAt
    const before = el.value.slice(0, from)
    const after = el.value.slice(replaceFrom === undefined ? el.selectionEnd : caretAt)
    const gap = before && !/\s$/.test(before) ? " " : ""
    const spaceAfter = after.startsWith(" ") ? "" : " "
    const inserted = `${gap}@${name}${spaceAfter}`
    pendingCaret.current = { at: before.length + inserted.length, read: false }
    setText(`${before}${inserted}${after}`)
    setPicker(null)
  }, [])

  React.useEffect(() => store.onMention((name) => insertMention(name)), [insertMention])

  // Picking a message to answer puts the caret in the box.
  React.useEffect(() => {
    if (replyingTo) input.current?.focus()
  }, [replyingTo])

  async function send() {
    if (!canSend) return
    setSending(true)
    setError("")
    try {
      // Code waiting as snippets goes after the text, each as a fenced block with its language.
      const body = [text.trim(), ...snippets.map(fenced)].filter(Boolean).join("\n\n")
      await store.send(
        body,
        ready.map((p) => p.file!.id),
        replyingTo?.id
      )
      store.replyTo(null)
      setText("")
      setSnippets([])
      setPicker(null)
      pending.clear()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setSending(false)
      input.current?.focus()
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Escape" && !isOpen && replyingTo) {
      e.preventDefault()
      store.replyTo(null)
      return
    }
    if (isOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault()
        const step = e.key === "ArrowDown" ? 1 : -1
        setActive((i) => (i + step + options.length) % options.length)
        return
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault()
        insertMention(options[Math.min(active, options.length - 1)]!.name, picker!.start)
        return
      }
      if (e.key === "Escape") {
        e.preventDefault()
        dismissedAt.current = picker!.start
        setPicker(null)
        return
      }
    }
    // A hardware keyboard sends on Enter. On a touch keyboard Enter makes a new line.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia("(pointer: coarse)").matches) {
      e.preventDefault()
      void send()
    }
  }

  function startTag() {
    const el = input.current
    const before = el ? el.value.slice(0, el.selectionStart) : ""
    insertAtCaret(before && !/\s$/.test(before) ? " @" : "@")
  }

  function openEditor(snippet: CodeSnippet | null) {
    editorKey.current += 1
    setEditor({ snippet, key: editorKey.current })
  }

  function saveSnippet(snippet: CodeSnippet) {
    setSnippets((list) =>
      list.some((s) => s.key === snippet.key) ? list.map((s) => (s.key === snippet.key ? snippet : s)) : [...list, snippet]
    )
    setEditor(null)
    requestAnimationFrame(() => input.current?.focus())
  }

  const direct = room?.kind === "direct"
  const placeholder = direct
    ? `Message ${room.directWith?.name ?? room.name}`
    : "Use @ to tag agents and people in the room"

  return (
    <div
      className={cn(
        "glass relative rounded-2xl pt-2.5 pr-3 pb-2.5 pl-3.5",
        "max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:pb-[calc(10px+env(safe-area-inset-bottom))]"
      )}
    >
      {isOpen && (
        <div
          id="mention-list"
          role="listbox"
          aria-label="Tag someone"
          className="glass-dense absolute bottom-full left-0 z-20 mb-2 w-full max-w-sm overflow-hidden rounded-2xl p-1 text-popover-foreground"
        >
          <p className="px-2 pt-1 pb-1.5 type-label font-normal text-muted-foreground">Tag someone</p>
          {options.map((m, i) => (
            <div
              key={m.id}
              id={`mention-${m.id}`}
              role="option"
              aria-selected={i === active}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 md:min-h-9",
                i === active && "bg-surface-raised"
              )}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                // Keeps the caret in the box, so the name goes where the tag was typed.
                e.preventDefault()
                insertMention(m.name, picker!.start)
              }}
            >
              <MemberAvatar
                name={m.name}
                kind={m.kind}
                online={m.online}
                avatarUrl={m.avatarUrl}
                identity={identityKey(m)}
                size="sm"
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate type-body-sm font-medium">{m.name}</span>
                <span className="truncate type-label font-normal text-muted-foreground">
                  {m.kind === "agent" ? `${m.ownerName}'s agent` : "Person"}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="request-slot">{top}</div>
      {!bannerDismissed && !direct && room?.approvalMode !== "auto" && <RuleNote />}

      {replyingTo && (
        <div className="mb-1.5 flex items-center gap-2 type-label font-normal text-muted-foreground">
          <CornerDownRight className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            Replying to <span className="font-medium text-foreground">{replyingTo.sender?.name ?? "the room"}</span>
            {replyingTo.text.trim() ? `: ${replyingTo.text.replace(/\s+/g, " ").slice(0, 120)}` : ""}
          </span>
          <button
            type="button"
            aria-label="Do not reply to that message"
            onClick={() => store.replyTo(null)}
            className="flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-surface-raised hover:text-foreground max-md:size-9"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {pending.items.length > 0 && (
        <div className="flex flex-wrap gap-2 pb-1">
          {pending.items.map((p) => (
            <PendingChip key={p.key} item={p} onRemove={() => pending.remove(p.key)} />
          ))}
        </div>
      )}

      {snippets.length > 0 && (
        <div className="flex max-h-[30dvh] flex-col gap-2 overflow-y-auto pb-1.5">
          {snippets.map((sn) => (
            <SnippetCard
              key={sn.key}
              snippet={sn}
              onEdit={() => openEditor(sn)}
              onRemove={() => setSnippets((list) => list.filter((x) => x.key !== sn.key))}
            />
          ))}
        </div>
      )}
      {editor && (
        <CodeSnippetDialog
          key={editor.key}
          open
          snippet={editor.snippet}
          onOpenChange={(open) => {
            if (!open) setEditor(null)
          }}
          onSave={saveSnippet}
        />
      )}

      <textarea
        ref={input}
        rows={1}
        value={text}
        maxLength={8000}
        aria-label="Message"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={isOpen ? "mention-list" : undefined}
        aria-activedescendant={isOpen ? `mention-${options[active]?.id}` : undefined}
        placeholder={placeholder}
        className="block max-h-[200px] min-h-10 w-full resize-none bg-transparent pt-1 pb-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:outline-none md:type-body"
        onChange={(e) => {
          setText(e.target.value)
          readTrigger(e.target.value, e.target.selectionStart)
        }}
        onSelect={(e) => readTrigger(e.currentTarget.value, e.currentTarget.selectionStart)}
        onBlur={() => setPicker(null)}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          const files = [...e.clipboardData.files]
          if (!files.length) return
          if (!e.clipboardData.getData("text")) e.preventDefault()
          pending.add(files.map(namedPaste))
        }}
      />

      <div className="-ml-1.5 flex items-center gap-0.5">
        <ToolButton label="Tag someone" onClick={startTag}>
          <AtSign />
        </ToolButton>
        <ToolButton label="Insert code" onClick={() => openEditor(null)}>
          <Code />
        </ToolButton>
        <ToolButton label="Attach files" onClick={() => fileInput.current?.click()}>
          <Paperclip />
        </ToolButton>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          className="hidden"
          onChange={(e) => {
            pending.add([...(e.target.files ?? [])])
            e.target.value = ""
          }}
        />
        <ApprovalModePicker />
        <span className="ml-auto hidden pr-2 type-label font-normal text-muted-foreground pointer-fine:inline max-xl:hidden">
          Enter to send · Shift+Enter for a new line
        </span>
        <Button
          type="button"
          size="icon"
          aria-label="Send"
          className="ml-auto size-[34px] rounded-full pointer-fine:xl:ml-0 max-md:size-11"
          disabled={!canSend}
          onClick={() => void send()}
        >
          {sending ? <Loader2 className="animate-spin" /> : <ArrowUp className="size-[18px]" />}
        </Button>
      </div>
      {(error || pending.notice) && (
        <p role="alert" className="pt-1 type-label font-normal text-destructive">
          {error || pending.notice}
        </p>
      )}
    </div>
  )
}
