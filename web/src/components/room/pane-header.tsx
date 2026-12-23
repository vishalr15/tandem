import * as React from "react"
import { Menu } from "lucide-react"
import { cn } from "cn"

import { useRoom } from "@/lib/store"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/**
 * The glass bar at the top of the middle column: a room's or a page's title and tools. On a
 * phone it runs edge to edge under the status bar and starts with the button for the rooms.
 */
export function PaneHeader({
  onOpenSidebar,
  className,
  children,
}: {
  onOpenSidebar: () => void
  className?: string
  children: React.ReactNode
}) {
  const { approvals } = useRoom()
  const waiting = approvals.length
  return (
    <header
      className={cn(
        "glass flex h-[52px] shrink-0 items-center gap-3 rounded-2xl pr-2.5 pl-[18px]",
        "max-md:h-[calc(52px+env(safe-area-inset-top))] max-md:gap-1.5 max-md:rounded-none max-md:border-x-0 max-md:border-t-0 max-md:pt-[env(safe-area-inset-top)] max-md:pl-1",
        className
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        className="relative text-muted-foreground md:hidden"
        aria-label={waiting ? `Rooms and pages: ${waiting} waiting for your OK` : "Rooms and pages"}
        onClick={onOpenSidebar}
      >
        <Menu />
        {waiting > 0 && <span className="absolute top-2.5 right-2.5 size-2 rounded-full bg-request" />}
      </Button>
      {children}
    </header>
  )
}

/** A 32px icon button in a pane header, named by its tooltip. */
export function HeaderButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string
  onClick: () => void
  className?: string
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          className={cn("text-muted-foreground hover:text-foreground", className)}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** A page in the middle column: its glass header, then its content scrolling on the ground. */
export function PageFrame({
  title,
  onOpenSidebar,
  tools,
  children,
}: {
  title: string
  onOpenSidebar: () => void
  tools?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col md:gap-3">
      <PaneHeader onOpenSidebar={onOpenSidebar}>
        <h1 className="min-w-0 flex-1 truncate type-display max-md:type-title">{title}</h1>
        {tools}
      </PaneHeader>
      <div className="pane-scroll min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}
