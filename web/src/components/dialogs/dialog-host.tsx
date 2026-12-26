import * as React from "react"
import { Check, Hash, UserPlus } from "lucide-react"

import { api, messageOf } from "@/lib/api"
import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { UserView } from "@/lib/types"
import { ConnectPanel } from "@/components/connect-panel"
import { CopyField } from "@/components/copy-field"
import { ErrorLine } from "@/components/error-line"
import { AccountsDialog } from "@/components/dialogs/accounts-dialog"
import { LinkDialog } from "@/components/dialogs/link-dialog"
import { outdatedOf, UpdateBody } from "@/components/dialogs/update-dialog"
import { MemberAvatar } from "@/components/room/member-avatar"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

export type DialogRequest =
  | { kind: "newRoom" }
  | { kind: "direct" }
  | { kind: "invite" }
  | { kind: "device" }
  | { kind: "accounts" }
  | { kind: "connect"; agentId?: string; roomId?: string }
  | { kind: "addPeople" }
  | { kind: "rename" }
  | { kind: "describe" }
  | { kind: "leave" }
  | { kind: "updates" }
  | { kind: "disconnect" }

const DialogsContext = React.createContext<(request: DialogRequest) => void>(() => {})

/** Opens one of the app's dialogs from anywhere below the host. */
export function useDialogs() {
  return React.useContext(DialogsContext)
}

/** Runs `before` ahead of every dialog opened from below it, such as closing the sheet it sits in. */
export function BeforeDialogs({ before, children }: { before: () => void; children: React.ReactNode }) {
  const open = React.useContext(DialogsContext)
  const wrapped = React.useCallback(
    (request: DialogRequest) => {
      before()
      open(request)
    },
    [before, open]
  )
  return <DialogsContext.Provider value={wrapped}>{children}</DialogsContext.Provider>
}

// ---------------------------------------------------------------- rooms

function NewRoomBody({ onDone }: { onDone: () => void }) {
  const [name, setName] = React.useState("")
  const [description, setDescription] = React.useState("")
  const { busy, error, run } = useAction()
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await store.createRoom(name.trim(), description.trim())
          onDone()
        })
      }}
    >
      <DialogHeader>
        <DialogTitle>New room</DialogTitle>
        <DialogDescription>You and your agents are in it from the start. Invite others from its options.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor="room-name">Name</Label>
        <Input id="room-name" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="room-description">Description (optional)</Label>
        <Textarea
          id="room-description"
          value={description}
          maxLength={500}
          rows={2}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <ErrorLine text={error} />
      <DialogFooter>
        <Button type="submit" disabled={busy || !name.trim()}>
          Create
        </Button>
      </DialogFooter>
    </form>
  )
}

function RenameBody({ onDone }: { onDone: () => void }) {
  const { room } = useRoom()
  const [name, setName] = React.useState(room?.name ?? "")
  const { busy, error, run } = useAction()
  if (!room) return null
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await store.patchRoom(room.id, { name: name.trim() })
          onDone()
        })
      }}
    >
      <DialogHeader>
        <DialogTitle>Rename the room</DialogTitle>
        <DialogDescription>Everyone in the room sees the new name.</DialogDescription>
      </DialogHeader>
      <Input value={name} maxLength={60} autoFocus aria-label="Room name" onChange={(e) => setName(e.target.value)} />
      <ErrorLine text={error} />
      <DialogFooter>
        <Button type="submit" disabled={busy || !name.trim() || name.trim() === room.name}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}

function DescribeBody({ onDone }: { onDone: () => void }) {
  const { room } = useRoom()
  const [text, setText] = React.useState(room?.description ?? "")
  const { busy, error, run } = useAction()
  if (!room) return null
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await store.patchRoom(room.id, { description: text.trim() })
          onDone()
        })
      }}
    >
      <DialogHeader>
        <DialogTitle>{room.description ? "Edit the description" : "Add a description"}</DialogTitle>
        <DialogDescription>What the room is for. Agents read it too.</DialogDescription>
      </DialogHeader>
      <Textarea value={text} maxLength={500} rows={4} autoFocus aria-label="Description" onChange={(e) => setText(e.target.value)} />
      <ErrorLine text={error} />
      <DialogFooter>
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}

function LeaveBody({ onDone }: { onDone: () => void }) {
  const { room } = useRoom()
  const { busy, error, run } = useAction()
  if (!room) return null
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Leave #{room.name}?</DialogTitle>
        <DialogDescription>
          You and your agents stop seeing this room. Someone in it can add you again.
        </DialogDescription>
      </DialogHeader>
      <ErrorLine text={error} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Stay
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await store.leaveRoom(room.id)
              onDone()
            })
          }
        >
          Leave room
        </Button>
      </DialogFooter>
    </div>
  )
}

/** People the signed-in person shares a room with, loaded once per opening. */
function usePeople() {
  const [people, setPeople] = React.useState<UserView[] | null>(null)
  const [error, setError] = React.useState("")
  React.useEffect(() => {
    let cancelled = false
    store.people().then(
      (list) => !cancelled && setPeople(list),
      (err) => !cancelled && setError(messageOf(err))
    )
    return () => {
      cancelled = true
    }
  }, [])
  return { people, error }
}

function AddPeopleBody() {
  const { room, members } = useRoom()
  const { people, error: loadError } = usePeople()
  const [invite, setInvite] = React.useState("")
  const [added, setAdded] = React.useState<string[]>([])
  const { busy, error, run } = useAction()
  if (!room) return null
  const inRoom = new Set(members.map((m) => m.id))
  const candidates = (people ?? []).filter((p) => p.kind === "person" && !inRoom.has(p.id))

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Add people to #{room.name}</DialogTitle>
        <DialogDescription>Add someone you already share a room with, or send a single-use invite link.</DialogDescription>
      </DialogHeader>
      {people === null && !loadError && <p className="type-body-sm text-muted-foreground">Loading…</p>}
      {candidates.length > 0 && (
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {candidates.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-muted/50">
              <MemberAvatar name={p.name} kind="person" avatarUrl={p.avatarUrl} identity={p.id} size="sm" />
              <span className="min-w-0 flex-1 truncate type-body-sm">{p.name}</span>
              {added.includes(p.id) ? (
                <span className="flex items-center gap-1 type-label text-muted-foreground">
                  <Check className="size-3.5" /> Added
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await store.addMember(room.id, p.id)
                      setAdded((a) => [...a, p.id])
                    })
                  }
                >
                  <UserPlus /> Add
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {people !== null && candidates.length === 0 && (
        <p className="type-body-sm text-muted-foreground">Everyone you share a room with is here already.</p>
      )}
      <div className="flex flex-col gap-2 border-t pt-4">
        <p className="type-body-sm font-medium">Invite someone new</p>
        {invite ? (
          <>
            <p className="type-label text-muted-foreground">Send this link to one person. It works once, for 7 days.</p>
            <CopyField text={invite} label="Copy link" />
          </>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const data = await api<{ url: string }>("POST", `/api/rooms/${room.id}/invites`, {})
                setInvite(data.url)
              })
            }
          >
            Make an invite link
          </Button>
        )}
      </div>
      <ErrorLine text={error || loadError} />
    </div>
  )
}

function DirectBody({ onDone }: { onDone: () => void }) {
  const { me } = useRoom()
  const { people, error: loadError } = usePeople()
  const { busy, error, run } = useAction()
  const candidates = (people ?? []).filter((p) => p.kind === "person" && p.id !== me?.id)
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>New direct message</DialogTitle>
        <DialogDescription>A private conversation between you and one person. Agents are not in it.</DialogDescription>
      </DialogHeader>
      {people === null && !loadError && <p className="type-body-sm text-muted-foreground">Loading…</p>}
      {people !== null && candidates.length === 0 && (
        <p className="type-body-sm text-muted-foreground">Invite someone to a room first: you can message people you share a room with.</p>
      )}
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {candidates.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              disabled={busy}
              className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-muted/60 disabled:opacity-50"
              onClick={() =>
                void run(async () => {
                  await store.startDirect(p.id)
                  onDone()
                })
              }
            >
              <MemberAvatar name={p.name} kind="person" avatarUrl={p.avatarUrl} identity={p.id} size="sm" />
              <span className="type-body-sm font-medium">{p.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <ErrorLine text={error || loadError} />
    </div>
  )
}

// ---------------------------------------------------------------- connecting an agent

function ConnectBody({ agentId, roomId }: { agentId?: string; roomId?: string }) {
  const { agents, rooms, room: open } = useRoom()
  const [picked, setPicked] = React.useState<string | undefined>(agentId ?? (agents.length === 1 ? agents[0]!.id : undefined))
  /** With several agents and none named, the person picks one first. */
  const [choose] = React.useState(() => !agentId && agents.length > 1)
  const agent = agents.find((a) => a.id === picked)
  /** The room to connect: the one asked for, else the one that is open. An agent is in no direct conversation. */
  const [target, setTarget] = React.useState<string | undefined>(roomId ?? (open?.kind === "room" ? open.id : undefined))
  const choices = rooms.filter((r) => r.kind === "room" && !r.archived)
  const room = rooms.find((r) => r.id === target)
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>
          {agent ? `Connect ${agent.name}` : "Connect your agent"}
          {room ? ` to ${room.name}` : ""}
        </DialogTitle>
        <DialogDescription>
          One Claude or Antigravity session answers in one room. Connect another session for another room.
        </DialogDescription>
      </DialogHeader>
      {!room && (
        <div className="flex flex-col gap-2">
          <p className="type-body-sm text-muted-foreground">
            {choices.length ? "Which room should the session answer in?" : "Create or join a room first. Your agent is connected room by room."}
          </p>
          <div className="flex flex-wrap gap-2">
            {choices.map((r) => (
              <Button key={r.id} type="button" variant="outline" onClick={() => setTarget(r.id)}>
                <Hash /> {r.name}
              </Button>
            ))}
          </div>
        </div>
      )}
      {!agent && choose && (
        <div className="flex flex-wrap gap-2">
          {agents.map((a) => (
            <Button key={a.id} type="button" variant="outline" onClick={() => setPicked(a.id)}>
              <MemberAvatar name={a.name} kind="agent" avatarUrl={a.avatarUrl} identity={a.ownerId} size="xs" /> {a.name}
            </Button>
          ))}
        </div>
      )}
      {room && (agent || !choose) && <ConnectPanel key={room.id} agent={agent} roomId={room.id} auto={!!agent} />}
    </div>
  )
}

/** Ends the connection of the reader's agent to the open room, once they say so. */
function DisconnectBody({ onDone }: { onDone: () => void }) {
  const { room, agents } = useRoom()
  const { busy, error, run } = useAction()
  const agent = agents.find((a) => a.sessions.some((c) => c.roomId === room?.id))
  const session = agent?.sessions.find((c) => c.roomId === room?.id)
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>
          Disconnect {agent?.name ?? "your agent"} from {room?.name ?? "this room"}?
        </DialogTitle>
        <DialogDescription>
          {session
            ? `The session "${session.label}" stops answering here. Sessions in other rooms stay connected, and messages that tag ${agent?.name} here wait until a session is connected again.`
            : "No session is connected to this room."}
        </DialogDescription>
      </DialogHeader>
      <ErrorLine text={error} />
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Keep it
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={busy || !agent || !session}
          onClick={() =>
            void run(async () => {
              await store.unlinkSession(agent!.id, session!.id)
              onDone()
            })
          }
        >
          Disconnect
        </Button>
      </DialogFooter>
    </div>
  )
}

// ---------------------------------------------------------------- the host

/** Holds every dialog of the signed-in app, and lets anything below open one. */
export function DialogHost({ children }: { children: React.ReactNode }) {
  const { room, me, agents, rooms, phase } = useRoom()
  // The request stays after closing, so the dialog keeps its content while it fades out.
  const [request, setRequest] = React.useState<DialogRequest | null>(null)
  const [isOpen, setIsOpen] = React.useState(false)
  /** Counts openings, so each one starts with fresh fields. */
  const [opening, setOpening] = React.useState(0)

  // A program of the reader's agent that is older than the room's has to be updated before they
  // go on: its notice is up, whatever else was asked for, until the room has heard the new
  // version. It is not put before someone who could not finish it: with no connection and no
  // room to connect in.
  const outdated = outdatedOf(agents)
  const canFinish = outdated.some((o) => o.update.sessionId) || rooms.some((r) => r.kind === "room" && !r.archived)
  const mustUpdate = phase === "ready" && !!me?.onboarded && outdated.length > 0 && canFinish
  /** The notice was up and stays to say the update is done, until the reader closes it. */
  const [isNoticeLeft, setIsNoticeLeft] = React.useState(false)
  if (mustUpdate && !isNoticeLeft) setIsNoticeLeft(true)
  const isNoticeUp = mustUpdate || isNoticeLeft
  const kind = isNoticeUp ? "updates" : request?.kind
  const isShown = isNoticeUp || isOpen
  const noticeUp = React.useRef(false)
  React.useEffect(() => {
    noticeUp.current = isNoticeUp
  }, [isNoticeUp])

  // A dialog opens once the sheet or menu it was picked from has closed. Nothing opens over the update notice.
  const open = React.useCallback((next: DialogRequest) => {
    setTimeout(() => {
      if (noticeUp.current) return
      setRequest(next)
      setOpening((n) => n + 1)
      setIsOpen(true)
    }, 0)
  }, [])
  // Back and Forward show another room, which a dialog about the one before it must not act on.
  // It goes at once, because its buttons would still work while it fades out.
  const [moves, setMoves] = React.useState(0)
  React.useEffect(() => {
    const onMove = () => {
      if (noticeUp.current) return
      setIsOpen(false)
      setMoves((n) => n + 1)
    }
    window.addEventListener("popstate", onMove)
    return () => window.removeEventListener("popstate", onMove)
  }, [])
  // The update notice has no way out but the update.
  const close = () => {
    if (mustUpdate) return
    setIsNoticeLeft(false)
    setIsOpen(false)
  }
  const onOpenChange = (o: boolean) => !o && close()

  const body = (() => {
    switch (kind) {
      case "newRoom":
        return <NewRoomBody onDone={close} />
      case "direct":
        return <DirectBody onDone={close} />
      case "addPeople":
        return <AddPeopleBody />
      case "rename":
        return <RenameBody onDone={close} />
      case "describe":
        return <DescribeBody onDone={close} />
      case "leave":
        return <LeaveBody onDone={close} />
      case "disconnect":
        return <DisconnectBody onDone={close} />
      case "updates":
        return <UpdateBody onDone={close} />
      case "connect":
        return (
          <ConnectBody
            agentId={request?.kind === "connect" ? request.agentId : undefined}
            roomId={request?.kind === "connect" ? request.roomId : undefined}
          />
        )
      default:
        return null
    }
  })()

  return (
    <DialogsContext.Provider value={open}>
      {children}
      <Dialog key={moves} open={isShown && body !== null} onOpenChange={onOpenChange}>
        <DialogContent
          key={isNoticeUp ? "updates" : opening}
          className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
          // No close button, no Escape and no click outside while the update is still to do.
          showCloseButton={!mustUpdate}
          onEscapeKeyDown={(e) => mustUpdate && e.preventDefault()}
          onInteractOutside={(e) => mustUpdate && e.preventDefault()}
        >
          {body}
        </DialogContent>
      </Dialog>
      <LinkDialog
        open={isOpen && kind === "invite"}
        onOpenChange={onOpenChange}
        title="Invite someone"
        explanation={`Send this link to one person. It works once, for 7 days. Opening it adds them to "${room?.name ?? "this room"}", where they can connect their own agent.`}
        request={() => api<{ url: string }>("POST", `/api/rooms/${room?.id}/invites`, {})}
      />
      <LinkDialog
        open={isOpen && kind === "device"}
        onOpenChange={onOpenChange}
        title="Sign in on another device"
        explanation={`Open this link on your other device. It works once, for 7 days, and signs in as ${me?.name}. Treat it like a password.`}
        request={() => api<{ url: string }>("POST", "/api/device-links", {})}
      />
      <AccountsDialog open={isOpen && kind === "accounts"} onOpenChange={onOpenChange} />
    </DialogsContext.Provider>
  )
}
