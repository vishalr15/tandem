import * as React from "react"
import { PanelLeftOpen, Plus, ShieldCheck, X } from "lucide-react"
import { cn } from "cn"

import { chatsWithNews, tabTitle } from "@/lib/live"
import { store, useRoom } from "@/lib/store"
import { MD, useMedia, XL } from "@/lib/use-media"
import { BeforeDialogs, DialogHost, useDialogs } from "@/components/dialogs/dialog-host"
import { PlaceLink } from "@/components/place-link"
import { SettingsPage } from "@/components/pages/settings-page"
import { ApprovalsPage } from "@/components/pages/approvals-page"
import { ArchivedPage } from "@/components/pages/archived-page"
import { Conversation } from "@/components/room/conversation"
import { PageFrame } from "@/components/room/pane-header"
import { LogoMark } from "@/components/logo"
import { RoomPanel } from "@/components/room/room-panel"
import { Sidebar } from "@/components/room/sidebar"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { WelcomeScreen } from "@/screens/welcome-screen"

const SIDEBAR_KEY = "ar_sidebar"

/** What the middle column shows when the person is in no room yet. */
function NoRoom({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const dialogs = useDialogs()
  return (
    <PageFrame title="Tandem" onOpenSidebar={onOpenSidebar}>
      <div className="flex min-h-full flex-col items-center justify-center gap-3 px-6 py-16 text-center">
        <LogoMark className="size-11" />
        <p className="type-title">No room yet</p>
        <p className="max-w-sm type-body-sm text-muted-foreground">
          Create a room, then add people to it. Your agent answers there once you connect a session to it.
        </p>
        <Button onClick={() => dialogs({ kind: "newRoom" })}>Create a room</Button>
      </div>
    </PageFrame>
  )
}

/** The narrow glass strip that stands in for the left panel while it is collapsed. */
function Rail({ onExpand }: { onExpand: () => void }) {
  const { approvals, view } = useRoom()
  const dialogs = useDialogs()
  const item =
    "relative flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-raised hover:text-foreground aria-[current=page]:bg-chip aria-[current=page]:text-foreground"
  return (
    <div className="flex h-full w-full flex-col items-center gap-1 py-3.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Show the rooms" onClick={onExpand} className={item}>
            <PanelLeftOpen className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Show the rooms</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <PlaceLink
            place={{ kind: "approvals" }}
            aria-label={approvals.length ? `Needs your OK: ${approvals.length} waiting` : "Needs your OK"}
            aria-current={view.kind === "approvals" ? "page" : undefined}
            onFollow={() => store.openView({ kind: "approvals" })}
            className={item}
          >
            <ShieldCheck className={cn("size-4", approvals.length > 0 && "text-request")} />
            {approvals.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 rounded-full bg-request-tint px-1 text-[10px] leading-4 font-semibold text-request-text" data-numeric>
                {approvals.length}
              </span>
            )}
          </PlaceLink>
        </TooltipTrigger>
        <TooltipContent side="right">Needs your OK</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="New room" onClick={() => dialogs({ kind: "newRoom" })} className={item}>
            <Plus className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">New room</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** A line to show once, such as the outcome of a provider sign-in, floating over the middle column. */
function Note({ text }: { text: string }) {
  return (
    <div
      role="status"
      className="glass-dense absolute top-[64px] left-1/2 z-30 flex w-[min(560px,calc(100%-24px))] -translate-x-1/2 items-start gap-2 rounded-2xl py-2.5 pr-2 pl-4 type-body-sm max-md:top-[calc(60px+env(safe-area-inset-top))]"
    >
      <p className="min-w-0 flex-1 py-1">{text}</p>
      <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label="Close this note" onClick={() => store.clearNote()}>
        <X />
      </Button>
    </div>
  )
}

/** A sheet that keeps focus on itself when it opens, so its first button does not show a tooltip. */
function PanelSheet({
  side,
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  side: "left" | "right"
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={side}
        className={cn(
          "w-[86%] gap-0 p-0",
          side === "left" ? "rounded-r-2xl border-y-0 border-l-0 sm:max-w-[300px]" : "rounded-l-2xl border-y-0 border-r-0 sm:max-w-[340px]"
        )}
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).focus()
        }}
      >
        <SheetTitle className="sr-only">{title}</SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  )
}

/**
 * The signed-in app: separate glass panes on a warm ground. Rooms on the left, the room or a page
 * in the middle, and in a room the requests and members on the right. The right panel is a sheet
 * below 1280px wide, and the left one below 768px.
 */
export function RoomScreen() {
  const { me, room, rooms, view, approvals, note } = useRoom()
  const [leftOpen, setLeftOpen] = React.useState(false)
  const [rightOpen, setRightOpen] = React.useState(false)
  const [collapsed, setCollapsed] = React.useState(() => localStorage.getItem(SIDEBAR_KEY) === "closed")
  const wide = useMedia(XL)
  const medium = useMedia(MD)
  const openLeft = React.useCallback(() => setLeftOpen(true), [])
  const closeLeft = React.useCallback(() => setLeftOpen(false), [])
  const openRight = React.useCallback(() => setRightOpen(true), [])
  const closeRight = React.useCallback(() => setRightOpen(false), [])

  const news = chatsWithNews(rooms, approvals)
  React.useEffect(() => {
    const where =
      view.kind === "approvals"
        ? "Needs your OK"
        : view.kind === "settings"
          ? "Settings"
          : view.kind === "archived"
            ? "Archived"
            : ((room?.kind === "direct" ? room.directWith?.name : room?.name) ?? "")
    document.title = tabTitle(news, where)
  }, [news, room, view.kind])

  // Back and Forward show another place, so a panel over the one before it closes.
  React.useEffect(() => {
    const onMove = () => {
      closeLeft()
      closeRight()
    }
    window.addEventListener("popstate", onMove)
    return () => window.removeEventListener("popstate", onMove)
  }, [closeLeft, closeRight])

  const collapse = (closed: boolean) => {
    localStorage.setItem(SIDEBAR_KEY, closed ? "closed" : "open")
    setCollapsed(closed)
  }

  if (me && !me.onboarded) return <WelcomeScreen />

  const inRoom = view.kind === "room" && !!room
  const page =
    view.kind === "approvals" ? (
      <ApprovalsPage onOpenSidebar={openLeft} />
    ) : view.kind === "settings" ? (
      <SettingsPage onOpenSidebar={openLeft} />
    ) : view.kind === "archived" ? (
      <ArchivedPage onOpenSidebar={openLeft} />
    ) : room ? (
      <Conversation onOpenSidebar={openLeft} onOpenDetails={wide ? undefined : openRight} />
    ) : (
      <NoRoom onOpenSidebar={openLeft} />
    )

  return (
    <DialogHost>
      <div className="flex h-dvh gap-3 md:p-3">
        {medium && (
          <aside
            aria-label="Rooms"
            className={cn("glass flex shrink-0 overflow-hidden rounded-2xl", collapsed ? "w-14" : "w-[272px]")}
          >
            {collapsed ? <Rail onExpand={() => collapse(false)} /> : <Sidebar onCollapse={() => collapse(true)} />}
          </aside>
        )}

        <main className="relative flex min-w-0 flex-1 flex-col">
          {page}
          {note && <Note text={note} />}
        </main>

        {inRoom && wide && (
          <aside aria-label="Requests and members" className="glass flex w-[320px] shrink-0 overflow-hidden rounded-2xl">
            <RoomPanel />
          </aside>
        )}
      </div>

      {!medium && (
        <PanelSheet
          side="left"
          open={leftOpen}
          onOpenChange={setLeftOpen}
          title="Rooms and pages"
          description="Switch rooms, see what needs your OK, and reach your account and your agent."
        >
          <BeforeDialogs before={closeLeft}>
            <Sidebar onNavigate={closeLeft} onClose={closeLeft} />
          </BeforeDialogs>
        </PanelSheet>
      )}
      {inRoom && !wide && (
        <PanelSheet
          side="right"
          open={rightOpen}
          onOpenChange={setRightOpen}
          title="Requests and members"
          description="What waits on your OK, and who is in this room."
        >
          <BeforeDialogs before={closeRight}>
            <RoomPanel onClose={closeRight} />
          </BeforeDialogs>
        </PanelSheet>
      )}
    </DialogHost>
  )
}
