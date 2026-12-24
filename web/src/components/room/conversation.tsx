import * as React from "react"
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Bot,
  LogOut,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  Text,
  Unplug,
  Upload,
  UserPlus,
  Users,
} from "lucide-react"

import { messageOf } from "@/lib/api"
import { answersIn, connectionIn } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { MD, useMedia } from "@/lib/use-media"
import { useDialogs } from "@/components/dialogs/dialog-host"
import { RequestList } from "@/components/room/approval-stack"
import { Composer, usePendingFiles } from "@/components/room/composer"
import { MemberAvatar } from "@/components/room/member-avatar"
import { MessageList } from "@/components/room/message-list"
import { HeaderButton, PaneHeader } from "@/components/room/pane-header"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/** The room's options: people, description, notifications, name, archive, leave. */
function RoomOptions() {
  const { room, agents } = useRoom()
  const dialogs = useDialogs()
  const [error, setError] = React.useState("")
  if (!room) return null
  const isRoom = room.kind !== "direct"
  const connected = agents.find((a) => connectionIn(a, room.id))
  const act = (work: () => Promise<void>) => {
    setError("")
    work().catch((err) => setError(messageOf(err)))
  }
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Room options" className="text-muted-foreground hover:text-foreground">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Room options</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        {isRoom && (
          <DropdownMenuItem onSelect={() => dialogs({ kind: "addPeople" })}>
            <UserPlus /> Add people
          </DropdownMenuItem>
        )}
        {isRoom && (
          <DropdownMenuItem onSelect={() => dialogs({ kind: "describe" })}>
            <Text /> {room.description ? "Edit description" : "Add description"}
          </DropdownMenuItem>
        )}
        {isRoom && (
          <>
            <DropdownMenuItem onSelect={() => dialogs({ kind: "connect" })}>
              <Bot /> {connected ? "Connect another session" : "Connect your agent"}
            </DropdownMenuItem>
            {connected && (
              <DropdownMenuItem onSelect={() => dialogs({ kind: "disconnect" })}>
                <Unplug /> Disconnect {connected.name}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={() => act(() => store.muteRoom(room.id, !room.muted))}>
          {room.muted ? <Bell /> : <BellOff />} {room.muted ? "Unmute notifications" : "Mute notifications"}
        </DropdownMenuItem>
        {isRoom && (
          <DropdownMenuItem onSelect={() => dialogs({ kind: "rename" })}>
            <Pencil /> Rename
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => act(() => store.archiveRoom(room.id, !room.archived))}>
          {room.archived ? <ArchiveRestore /> : <Archive />} {room.archived ? "Unarchive" : "Archive"}
        </DropdownMenuItem>
        {isRoom && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => dialogs({ kind: "leave" })}>
              <LogOut /> Leave room
            </DropdownMenuItem>
          </>
        )}
        {error && <p className="px-2 py-1 type-label font-normal text-destructive">{error}</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The open room: a glass header and message box over the messages, which scroll under both. */
export function Conversation({
  onOpenSidebar,
  onOpenDetails,
}: {
  onOpenSidebar: () => void
  /** Opens the right panel where it is a sheet; absent where it is always shown. */
  onOpenDetails?: () => void
}) {
  const { room, members, connected, approvals, agents: mine } = useRoom()
  const dialogs = useDialogs()
  const medium = useMedia(MD)
  const pending = usePendingFiles()
  const [dragging, setDragging] = React.useState(false)
  const dragDepth = React.useRef(0)
  const dock = React.useRef<HTMLDivElement>(null)
  const [dockHeight, setDockHeight] = React.useState(140)

  // The messages leave room at their end for the message box, however tall it grows.
  React.useLayoutEffect(() => {
    const el = dock.current
    if (!el) return
    const observer = new ResizeObserver(() => setDockHeight(el.offsetHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  if (!room) return null
  const people = members.filter((m) => m.kind === "person")
  const agents = members.filter((m) => m.kind === "agent")
  const direct = room.kind === "direct"
  // The robot button stays for as long as no program of the reader's agent is answering here.
  const absent = !mine.some((a) => answersIn(a, room.id))
  const stopped = mine.find((a) => connectionIn(a, room.id))
  const title = direct ? (room.directWith?.name ?? room.name) : room.name
  // While the room's members are still being fetched, the counts the room list has stand in.
  const peopleCount = members.length ? people.length : room.people
  const agentCount = members.length ? agents.length : room.agents
  const counts = `${peopleCount} ${peopleCount === 1 ? "person" : "people"} · ${agentCount} ${agentCount === 1 ? "agent" : "agents"}`

  const hasFiles = (e: React.DragEvent) => [...e.dataTransfer.types].includes("Files")

  return (
    <div
      className="relative min-h-0 flex-1 overflow-hidden"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        dragDepth.current += 1
        setDragging(true)
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault()
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return
        dragDepth.current -= 1
        if (dragDepth.current <= 0) setDragging(false)
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        dragDepth.current = 0
        setDragging(false)
        pending.add([...e.dataTransfer.files])
      }}
    >
      {/* A room of its own starts at its end, with nothing carried over from the last one. */}
      <MessageList key={room.id} bottomSpace={dockHeight + 24} />

      <PaneHeader onOpenSidebar={onOpenSidebar} className="absolute inset-x-0 top-0 z-10">
        {direct && (
          <MemberAvatar
            name={title}
            kind="person"
            avatarUrl={room.directWith?.avatarUrl}
            identity={room.directWith?.id}
            size="sm"
            className="max-md:hidden"
          />
        )}
        <div className="flex min-w-0 flex-1 items-baseline gap-3">
          <h1 className="shrink-0 truncate type-display max-md:min-w-0 max-md:shrink max-md:type-title">{title}</h1>
          <p className="min-w-0 truncate type-body-sm text-muted-foreground max-sm:hidden" title={room.description || undefined}>
            {!connected
              ? "Reconnecting…"
              : direct
                ? "Direct message, just the two of you"
                : room.description
                  ? `${room.description} · ${counts}`
                  : counts}
          </p>
        </div>
        {!direct && absent && (
          <HeaderButton
            label={
              stopped ? `${stopped.name} is offline here: connect a session` : mine[0] ? `Connect ${mine[0].name}` : "Connect your agent"
            }
            onClick={() => dialogs({ kind: "connect", agentId: mine[0]?.id, roomId: room.id })}
            className="relative"
          >
            <Bot />
            <span className="absolute top-1.5 right-1.5 size-[7px] rounded-full bg-request ring-2 ring-background" aria-hidden />
          </HeaderButton>
        )}
        {!direct && (
          <HeaderButton label="Add people" onClick={() => dialogs({ kind: "addPeople" })} className="max-sm:hidden">
            <UserPlus />
          </HeaderButton>
        )}
        {onOpenDetails && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                aria-label={approvals.length ? `Requests and members: ${approvals.length} need your OK` : "Requests and members"}
                className="h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
                onClick={onOpenDetails}
              >
                {approvals.length > 0 ? (
                  <>
                    <ShieldCheck className="text-request" />
                    <span className="type-label font-semibold text-request-text" data-numeric>
                      {approvals.length}
                    </span>
                  </>
                ) : (
                  <Users />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Requests and members</TooltipContent>
          </Tooltip>
        )}
        <RoomOptions />
      </PaneHeader>

      <div ref={dock} className="absolute inset-x-0 bottom-0 z-10">
        <Composer
          pending={pending}
          top={medium ? undefined : <RequestList first onShowAll={onOpenDetails} className="mb-2" />}
        />
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-ring bg-background/70 backdrop-blur-sm">
          <p className="flex items-center gap-2 type-body-sm font-medium">
            <Upload className="size-4" /> Drop to attach
          </p>
        </div>
      )}
    </div>
  )
}
