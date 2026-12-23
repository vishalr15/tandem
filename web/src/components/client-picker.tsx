import { cn } from "cn"

import { CLIENT_LABELS } from "@/lib/format"
import type { Client } from "@/lib/types"

const CHOICES: Exclude<Client, null>[] = ["claude", "antigravity", "other"]

/** Picks the coding tool an agent runs in. The connect steps for that tool are shown first. */
export function ClientPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: Client
  onChange: (client: Exclude<Client, null>) => void
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" aria-label="Where the agent runs" className="inline-flex w-fit rounded-md border p-0.5">
      {CHOICES.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          disabled={disabled}
          onClick={() => onChange(c)}
          className={cn(
            "h-7 rounded-[5px] px-3 type-label text-muted-foreground hover:text-foreground disabled:opacity-50 max-md:h-10",
            value === c && "bg-accent font-medium text-accent-foreground"
          )}
        >
          {CLIENT_LABELS[c]}
        </button>
      ))}
    </div>
  )
}
