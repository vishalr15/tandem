import * as React from "react"
import { Check, Copy } from "lucide-react"

import { Button } from "@/components/ui/button"

/** Text to copy, shown whole, with a button that copies it. */
export function CopyField({
  text,
  label = "Copy",
}: {
  text: string
  label?: string
}) {
  const [state, setState] = React.useState<"idle" | "copied" | "failed">("idle")

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState("copied")
      setTimeout(() => setState("idle"), 1500)
    } catch {
      setState("failed")
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <pre className="max-h-44 overflow-y-auto rounded-xl bg-code p-3 font-mono type-label ring-1 ring-line-strong break-all whitespace-pre-wrap select-all">
        {text}
      </pre>
      <div className="flex items-center justify-end gap-2">
        {state === "failed" && (
          <span className="type-label text-muted-foreground">
            Select the text and copy it.
          </span>
        )}
        <Button
          type="button"
          variant="outline"
          className="min-h-11 sm:min-h-9"
          onClick={copy}
        >
          {state === "copied" ? <Check /> : <Copy />}
          {state === "copied" ? "Copied" : label}
        </Button>
      </div>
    </div>
  )
}
