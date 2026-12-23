import * as React from "react"
import { Check, Copy } from "lucide-react"

import { Button } from "@/components/ui/button"

/** One command line with a button that copies it; `label` names it for screen readers. */
export function Command({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = React.useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // The line stays selectable when the clipboard is not available.
    }
  }

  return (
    <span className="mt-1 flex items-start gap-1">
      <code className="min-w-0 flex-1 rounded-md bg-code px-2 py-1.5 font-mono type-label ring-1 ring-line-strong wrap-anywhere select-all">
        {/* A line wraps between its words; a word is broken only when it is wider than the box. */}
        {text.split(" ").map((word, i) => (
          <React.Fragment key={i}>
            {i > 0 && " "}
            <span className="inline-block max-w-full align-top">{word}</span>
          </React.Fragment>
        ))}
      </code>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Copy ${label ?? text.split(" http")[0].replace(/:$/, "")}`}
        onClick={copy}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </span>
  )
}
