import * as React from "react"
import {
  Archive,
  Bell,
  BellOff,
  Bot,
  Hash,
  KeyRound,
  LaptopMinimal,
  LogOut,
  MessagesSquare,
  Monitor,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  X,
} from "lucide-react"
import { cn } from "cn"

import { store, useRoom } from "@/lib/store"
import type { RoomSummary } from "@/lib/types"
import { useDialogs } from "@/components/dialogs/dialog-host"
import { useTheme, type Theme } from "@/components/theme-provider"
import { MemberAvatar } from "@/components/room/member-avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

function NavItem({
  icon: Icon,
  label,
  count,
  signal = false,
  active,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  count?: number
  /** The row waits on the reader: its icon and count take Request Clay while the count is above 0. */
  signal?: boolean
  active?: boolean
  onClick: () => void
}) {
  const waiting = signal && !!count
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 type-body-sm text-muted-foreground hover:bg-surface-raised hover:text-foreground max-md:h-11 pointer-coarse:h-11",
        waiting && "text-foreground",
        active && "bg-chip font-medium text-foreground ring-1 ring-line-strong hover:bg-chip"
      )}
    >
      <Icon className={cn("size-4 shrink-0", waiting && "text-request")} />
      <span className="flex-1 truncate text-left">{label}</span>
      {!!count && (
        <span
          data-numeric
          className={cn(
            "rounded-full px-[7px] text-[11px] leading-[18px] font-semibold",
            waiting ? "bg-request-tint text-request-text" : "bg-chip text-muted-foreground"
          )}
        >
          {count}
        </span>
      )}
    </button>
  )
}

function SectionHeading({ label, onAdd, addLabel }: { label: string; onAdd?: () => void; addLabel?: string }) {
  return (
    <div className="flex items-center justify-between pt-5 pr-1 pb-1.5 pl-2.5">
      <h2 className="type-label font-medium text-muted-foreground">{label}</h2>
      {onAdd && (
        <button
          type="button"
          aria-label={addLabel}
          onClick={onAdd}
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-raised hover:text-foreground max-md:size-10 pointer-coarse:size-10"
        >
          <Plus className="size-3.5" />
        </button>
      )}
    </div>
  )
}

/** One room or direct conversation in the list, with its unread state. */
function RoomRow({ room, active, onPick }: { room: RoomSummary; active: boolean; onPick: () => void }) {
  const unread = !active && room.unread > 0
  const mention = !active && room.mentions > 0
  const label =
    room.kind === "direct" ? (room.directWith?.name ?? room.name) : room.name
  return (
    <button
      type="button"
      onClick={onPick}
      aria-current={active ? "true" : undefined}
      title={room.lastMessage ? `${room.lastMessage.senderName ?? "room"}: ${room.lastMessage.text}` : undefined}
      className={cn(
        "flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 type-body-sm text-muted-foreground hover:bg-surface-raised hover:text-foreground max-md:h-11 pointer-coarse:h-11",
        unread && "font-medium text-foreground",
        active && "bg-chip font-medium text-foreground ring-1 ring-line-strong hover:bg-chip",
        room.muted && !active && "opacity-60"
      )}
    >
      {room.kind === "direct" ? (
        <MemberAvatar
          name={label}
          kind="person"
          avatarUrl={room.directWith?.avatarUrl}
          identity={room.directWith?.id}
          size="xs"
        />
      ) : (
        <Hash className="size-4 shrink-0" />
      )}
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {room.muted && <BellOff className="size-3.5 shrink-0" aria-label="Muted" />}
      {mention && (
        <span
          className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold text-primary-foreground"
          aria-label="You were mentioned"
        >
          @
        </span>
      )}
      {unread && (
        <span
          data-numeric
          className="rounded-full bg-chip px-[7px] text-[11px] leading-[18px] font-semibold text-foreground"
          aria-label={`${room.unread} unread`}
        >
          {room.unread > 99 ? "99+" : room.unread}
        </span>
      )}
    </button>
  )
}

/** How many of the reader's rooms their agent is connected to, in a few words. */
function agentLine(agents: { name: string; sessions: unknown[] }[], roomCount: number): string {
  const agent = agents[0]
  if (!agent) return "No agent yet"
  const connected = agent.sessions.length
  if (!connected) return `${agent.name} is not connected`
  return `${agent.name}: ${connected} of ${Math.max(roomCount, connected)} ${roomCount === 1 ? "room" : "rooms"}`
}

/** The agents seen in any room this session, connected ones first. */
function AgentsOnlineMenu() {
  const { knownAgents } = useRoom()
  const online = knownAgents.filter((a) => a.online)
  const sorted = [...knownAgents].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Bot /> Agents online
        <span className="ml-auto type-label font-normal text-muted-foreground" data-numeric>
          {online.length}
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-80 w-64 overflow-y-auto">
        {sorted.length === 0 && <p className="px-2 py-1.5 type-body-sm text-muted-foreground">No agents yet.</p>}
        {sorted.map((a) => (
          <div key={a.id} className="flex min-h-9 items-center gap-2.5 px-2 py-1">
            <MemberAvatar name={a.name} kind="agent" avatarUrl={a.avatarUrl} identity={a.ownerId} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate type-body-sm">{a.name}</span>
              <span className="block truncate type-label font-normal text-muted-foreground">{a.ownerName}'s agent</span>
            </span>
            <span
              className={cn("size-[7px] shrink-0 rounded-full", a.online ? "bg-online" : "bg-muted-foreground/60")}
              aria-label={a.online ? "online" : "offline"}
            />
          </div>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/**
 * Offers browser notifications once, until the person turns them on or says no. Browsers only
 * ask for the permission after a click, so the page cannot turn them on by itself.
 */
function NotificationsOffer() {
  const { notificationsDecided } = useRoom()
  const [notice, setNotice] = React.useState("")
  const supported = typeof Notification !== "undefined" && Notification.permission !== "denied"
  if (notificationsDecided || !supported) return null
  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-control p-2.5 ring-1 ring-line-strong">
      <div className="flex items-start gap-2">
        <Bell className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="min-w-0 flex-1 type-body-sm text-muted-foreground">
          Get a notification when someone writes while you are away.
        </p>
        <button
          type="button"
          aria-label="No notifications"
          onClick={() => void store.setNotifications(false)}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-raised hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <Button size="sm" variant="outline" className="self-start" onClick={() => void store.setNotifications(true).then(setNotice)}>
        Turn on notifications
      </Button>
      {notice && <p className="type-label text-destructive">{notice}</p>}
    </div>
  )
}

/** The foot of the left panel: the reader, how their agents stand, their menu and Settings. */
function AccountRow({ onNavigate }: { onNavigate?: () => void }) {
  const { me, agents, rooms, providers, notificationsOn } = useRoom()
  const { theme, setTheme } = useTheme()
  const dialogs = useDialogs()
  const [notice, setNotice] = React.useState("")
  if (!me) return null
  const first = agents.find((a) => a.online) ?? agents[0]
  const settings = () => {
    store.openView({ kind: "settings" })
    onNavigate?.()
  }
  return (
    <div className="flex items-center gap-1 border-t pt-2.5">
      <DropdownMenu onOpenChange={() => setNotice("")}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Your account: agents, notifications, theme, sign out"
            className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 text-left hover:bg-surface-raised"
          >
            <MemberAvatar name={me.name} kind="person" avatarUrl={me.avatarUrl} identity={me.id} />
            <span className="min-w-0">
              <span className="block truncate type-body-sm font-medium">{me.name}</span>
              <span className="flex items-center gap-1.5 truncate type-label font-normal text-muted-foreground">
                {agents.some((a) => a.online) && <span className="size-[7px] shrink-0 rounded-full bg-online" aria-hidden />}
                {agentLine(agents, rooms.filter((r) => r.kind === "room").length)}
              </span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-64">
          <DropdownMenuLabel className="flex flex-col">
            <span className="type-body-sm text-foreground">{me.name}</span>
            <span className="type-label font-normal text-muted-foreground">Signed in</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={settings}>
            <Settings /> Settings
            <span className="ml-auto type-label font-normal text-muted-foreground">You, agents</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => dialogs({ kind: "connect", agentId: first?.id })}>
            <LaptopMinimal /> {first ? `Connect ${first.name}` : "Set up your agent"}
          </DropdownMenuItem>
          <AgentsOnlineMenu />
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault()
              void store.setNotifications(!notificationsOn).then(setNotice)
            }}
          >
            {notificationsOn ? <Bell /> : <BellOff />} Notifications
            <span className="ml-auto type-label font-normal text-muted-foreground">{notificationsOn ? "On" : "Off"}</span>
          </DropdownMenuItem>
          {notice && <p className="px-2 pb-1 type-label font-normal text-destructive">{notice}</p>}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {theme === "light" ? <Sun /> : theme === "dark" ? <Moon /> : <Monitor />} Theme
              <span className="ml-auto type-label font-normal text-muted-foreground">
                {theme === "dark" ? "Dark" : theme === "light" ? "Light" : "System"}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as Theme)}>
                <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {providers.length > 0 && (
            <DropdownMenuItem onSelect={() => dialogs({ kind: "accounts" })}>
              <KeyRound /> Sign-in accounts
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => dialogs({ kind: "device" })}>
            <Smartphone /> Sign in on another device
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void store.signOut()}>
            <LogOut /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Settings" className="text-muted-foreground hover:text-foreground" onClick={settings}>
            <Settings />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">Settings</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** The left panel: rooms, direct conversations, what needs the reader's OK, and the reader. */
export function Sidebar({
  onNavigate,
  onCollapse,
  onClose,
  className,
}: {
  /** Called after a pick that should close the panel where it is a sheet. */
  onNavigate?: () => void
  onCollapse?: () => void
  /** Closes the panel where it is a sheet. */
  onClose?: () => void
  className?: string
}) {
  const { rooms, roomId, view, approvals } = useRoom()
  const dialogs = useDialogs()
  const [query, setQuery] = React.useState("")
  const search = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const q = query.trim().toLowerCase()
  const matches = (r: RoomSummary) =>
    !q || r.name.toLowerCase().includes(q) || (r.directWith?.name.toLowerCase().includes(q) ?? false)
  const live = rooms.filter((r) => !r.archived && matches(r))
  const direct = live.filter((r) => r.kind === "direct")
  const groups = live.filter((r) => r.kind !== "direct")
  const archived = rooms.filter((r) => r.archived).length
  const pick = (id: string) => {
    void store.openRoom(id)
    setQuery("")
    onNavigate?.()
  }
  const go = (kind: "approvals" | "archived") => {
    store.openView({ kind })
    onNavigate?.()
  }
  const iconButton =
    "flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-raised hover:text-foreground max-md:size-11 pointer-coarse:size-11"

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col gap-3 px-3.5 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
        className
      )}
    >
      <div className="flex items-center gap-1 pl-1">
        <span className="flex flex-1 items-center gap-2.5 text-[15px] font-semibold tracking-[-0.01em]">
          <span className="flex size-[26px] items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <MessagesSquare className="size-3.5" />
          </span>
          tandem
        </span>
        {onCollapse && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label="Collapse the rooms" onClick={onCollapse} className={iconButton}>
                <PanelLeftClose className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Collapse the rooms</TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label="New room" onClick={() => dialogs({ kind: "newRoom" })} className={iconButton}>
              <Plus className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent>New room</TooltipContent>
        </Tooltip>
        {onClose && (
          <button type="button" aria-label="Close the rooms" onClick={onClose} className={iconButton}>
            <X className="size-4" />
          </button>
        )}
      </div>

      <label className="flex h-8 shrink-0 items-center gap-2 rounded-lg bg-control px-3 type-body-sm text-muted-foreground ring-1 ring-line-strong focus-within:ring-muted-foreground/60 max-md:h-11 pointer-coarse:h-11">
        <Search className="size-4 shrink-0" />
        <input
          ref={search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("")
            if (e.key === "Enter" && live[0]) pick(live[0].id)
          }}
          placeholder="Search rooms"
          aria-label="Search rooms"
          className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-none max-md:text-base"
        />
        <kbd className="font-sans type-label font-medium max-md:hidden">{IS_MAC ? "⌘K" : "Ctrl K"}</kbd>
      </label>

      <nav className="pane-scroll -mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1" aria-label="Rooms and pages">
        <NavItem
          icon={ShieldCheck}
          label="Needs your OK"
          count={approvals.length}
          signal
          active={view.kind === "approvals"}
          onClick={() => go("approvals")}
        />
        <NavItem
          icon={Archive}
          label="Archived"
          count={archived}
          active={view.kind === "archived"}
          onClick={() => go("archived")}
        />

        <SectionHeading label="Rooms" onAdd={() => dialogs({ kind: "newRoom" })} addLabel="New room" />
        {groups.map((r) => (
          <RoomRow key={r.id} room={r} active={view.kind === "room" && r.id === roomId} onPick={() => pick(r.id)} />
        ))}

        <SectionHeading label="Direct" onAdd={() => dialogs({ kind: "direct" })} addLabel="New direct message" />
        {direct.map((r) => (
          <RoomRow key={r.id} room={r} active={view.kind === "room" && r.id === roomId} onPick={() => pick(r.id)} />
        ))}
        {direct.length === 0 && !q && (
          <button
            type="button"
            onClick={() => dialogs({ kind: "direct" })}
            className="flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 type-body-sm text-muted-foreground hover:bg-surface-raised hover:text-foreground max-md:h-11 pointer-coarse:h-11"
          >
            <Plus className="size-4" /> Message someone
          </button>
        )}
        {q && live.length === 0 && (
          <p className="px-2.5 py-2 type-body-sm text-muted-foreground">No room matches “{query}”.</p>
        )}
      </nav>

      <NotificationsOffer />
      <AccountRow onNavigate={onNavigate} />
    </div>
  )
}
