import { ChevronDown, Hand, Zap } from "lucide-react"
import { cn } from "cn"

import { store, useRoom } from "@/lib/store"
import type { ApprovalMode } from "@/lib/types"
import { useAction } from "@/lib/use-action"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

const MODES = {
  ask: { label: "Ask permissions", icon: Hand },
  auto: { label: "Auto mode", icon: Zap },
} as const

/**
 * How the reader's agent gets its approvals in the open room: it asks each time, or auto mode
 * allows each request as it is made. It sits in the message box, for a reader with an agent.
 */
export function ApprovalModePicker() {
  const { room, agents, approvals } = useRoom()
  const { busy, error, run } = useAction()
  const agent = agents[0]
  if (!room || room.kind === "direct" || !agent) return null
  const mode = room.approvalMode
  const waiting = approvals.filter((a) => a.room?.id === room.id).length
  const { label, icon: Icon } = MODES[mode]

  const describe: Record<ApprovalMode, string> = {
    ask: `${agent.name} asks you before it shares your code, files or anything about you, and before it acts for someone else.`,
    auto: [
      `${agent.name} goes ahead without asking you, also when someone else here asks it for something.`,
      waiting === 0 || mode === "auto"
        ? ""
        : waiting === 1
          ? "The request waiting now is approved too."
          : `The ${waiting} requests waiting now are approved too.`,
      agent.client === "claude"
        ? "Claude's own prompts on your computer still show."
        : "",
    ]
      .filter(Boolean)
      .join(" "),
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-label={`Approvals in this room: ${label}`}
            className={cn(
              "ml-1 h-[30px] gap-1.5 px-2 font-normal max-md:h-9",
              mode === "auto"
                ? "bg-chip text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon />
            {label}
            <ChevronDown className="size-3 opacity-70" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="w-[min(21rem,calc(100vw-2rem))]"
        >
          <DropdownMenuLabel>
            Approvals for {agent.name} in this room
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={mode}
            onValueChange={(next) => {
              if (next !== mode)
                void run(() =>
                  store.setApprovalMode(room.id, next as ApprovalMode)
                )
            }}
          >
            {(Object.keys(MODES) as ApprovalMode[]).map((key) => {
              const { label, icon: Icon } = MODES[key]
              return (
                <DropdownMenuRadioItem
                  key={key}
                  value={key}
                  className="items-start gap-2.5 py-2 pl-2"
                >
                  <Icon className="mt-0.5" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="type-body-sm font-medium">{label}</span>
                    <span className="type-label font-normal text-muted-foreground">
                      {describe[key]}
                    </span>
                  </span>
                </DropdownMenuRadioItem>
              )
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <span
          role="alert"
          className="min-w-0 truncate type-label font-normal text-destructive"
          title={error}
        >
          {error}
        </span>
      )}
    </>
  )
}
