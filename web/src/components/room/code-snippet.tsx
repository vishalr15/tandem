import * as React from "react"
import { Pencil, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"

/** A piece of code waiting in the message box, sent as a fenced block with its language. */
export interface CodeSnippet {
  key: string
  /** The Markdown language name, or "" for plain text. */
  language: string
  code: string
}

/** The languages the editor offers, by the name Markdown fences use. */
export const CODE_LANGUAGES: { value: string; label: string }[] = [
  { value: "", label: "Plain text" },
  { value: "bash", label: "Bash" },
  { value: "c", label: "C" },
  { value: "cpp", label: "C++" },
  { value: "csharp", label: "C#" },
  { value: "css", label: "CSS" },
  { value: "dart", label: "Dart" },
  { value: "diff", label: "Diff" },
  { value: "gdscript", label: "GDScript" },
  { value: "go", label: "Go" },
  { value: "html", label: "HTML" },
  { value: "java", label: "Java" },
  { value: "javascript", label: "JavaScript" },
  { value: "json", label: "JSON" },
  { value: "kotlin", label: "Kotlin" },
  { value: "markdown", label: "Markdown" },
  { value: "php", label: "PHP" },
  { value: "powershell", label: "PowerShell" },
  { value: "python", label: "Python" },
  { value: "ruby", label: "Ruby" },
  { value: "rust", label: "Rust" },
  { value: "sql", label: "SQL" },
  { value: "swift", label: "Swift" },
  { value: "typescript", label: "TypeScript" },
  { value: "xml", label: "XML" },
  { value: "yaml", label: "YAML" },
]

const LANGUAGE_KEY = "ar_code_language"

export function languageLabel(value: string): string {
  return CODE_LANGUAGES.find((l) => l.value === value)?.label ?? value
}

/**
 * The snippet as a Markdown code block. The fence is longer than any run of backticks in the
 * code, so code that holds ``` itself stays inside the block.
 */
export function fenced(snippet: CodeSnippet): string {
  const longest = Math.max(0, ...[...snippet.code.matchAll(/`+/g)].map((m) => m[0].length))
  const fence = "`".repeat(Math.max(3, longest + 1))
  return `${fence}${snippet.language}\n${snippet.code.replace(/\s+$/, "")}\n${fence}`
}

/**
 * The code editor: a language, then the code in a monospace box where Tab indents. Opens empty
 * for a new snippet, or with a snippet to change it. Give it a new `key` for each opening, so it
 * starts from that snippet.
 */
export function CodeSnippetDialog({
  open,
  snippet,
  onOpenChange,
  onSave,
}: {
  open: boolean
  snippet: CodeSnippet | null
  onOpenChange: (open: boolean) => void
  onSave: (snippet: CodeSnippet) => void
}) {
  // A new snippet starts in the language used last time.
  const [language, setLanguage] = React.useState(() => snippet?.language ?? localStorage.getItem(LANGUAGE_KEY) ?? "")
  const [code, setCode] = React.useState(snippet?.code ?? "")
  const area = React.useRef<HTMLTextAreaElement>(null)

  const save = () => {
    if (!code.trim()) return
    localStorage.setItem(LANGUAGE_KEY, language)
    onSave({ key: snippet?.key ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`, language, code })
  }

  /** Tab puts two spaces at the caret instead of leaving the box. */
  const indent = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault()
      save()
      return
    }
    if (e.key !== "Tab" || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    const el = e.currentTarget
    const { selectionStart: start, selectionEnd: end } = el
    const next = `${el.value.slice(0, start)}  ${el.value.slice(end)}`
    setCode(next)
    requestAnimationFrame(() => el.setSelectionRange(start + 2, start + 2))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-4 sm:max-w-2xl"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          area.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{snippet ? "Edit code" : "Insert code"}</DialogTitle>
          <DialogDescription>It is sent as a code block, with its language shown above it.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="code-language">Language</Label>
          <select
            id="code-language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="h-[34px] w-56 rounded-lg border border-line-strong bg-control px-2.5 type-body-sm text-foreground outline-none focus-visible:border-muted-foreground/70"
          >
            {CODE_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value} className="bg-surface text-foreground">
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="code-body">Code</Label>
          <textarea
            id="code-body"
            ref={area}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={indent}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            rows={14}
            placeholder="Paste or type your code"
            className="max-h-[50dvh] min-h-48 w-full resize-y rounded-xl border border-line-strong bg-code px-3 py-2.5 font-mono text-[12.5px] leading-5 whitespace-pre text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-muted-foreground/70"
          />
          <p className="type-label font-normal text-muted-foreground pointer-coarse:hidden">Tab indents. ⌘ or Ctrl + Enter inserts it.</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!code.trim()} onClick={save}>
            {snippet ? "Save" : "Insert"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A snippet waiting in the message box: its language and first lines, to change or take out. */
export function SnippetCard({
  snippet,
  onEdit,
  onRemove,
}: {
  snippet: CodeSnippet
  onEdit: () => void
  onRemove: () => void
}) {
  const lines = snippet.code.replace(/\s+$/, "").split("\n")
  const shown = lines.slice(0, 5)
  return (
    <div className="overflow-hidden rounded-xl bg-code ring-1 ring-line-strong">
      <div className="flex h-7 items-center gap-1 border-b pr-1 pl-3 type-label text-muted-foreground">
        <span className="flex-1 truncate">{languageLabel(snippet.language) || "Plain text"}</span>
        <span className="font-normal" data-numeric>
          {lines.length} {lines.length === 1 ? "line" : "lines"}
        </span>
        <button
          type="button"
          onClick={onEdit}
          aria-label="Edit the code"
          title="Edit"
          className="ml-1 flex size-6 items-center justify-center rounded-md hover:bg-surface-raised hover:text-foreground"
        >
          <Pencil className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label="Take the code out"
          title="Remove"
          className="flex size-6 items-center justify-center rounded-md hover:bg-surface-raised hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <pre className="overflow-hidden px-3 py-2 font-mono text-[12.5px] leading-5 whitespace-pre text-foreground">
        {shown.join("\n")}
        {lines.length > shown.length && <span className="text-muted-foreground">{"\n"}…</span>}
      </pre>
    </div>
  )
}
