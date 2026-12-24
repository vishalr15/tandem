import { AtSign, Bot, X } from "lucide-react"
import { cn } from "cn"

import { answersIn, CLIENT_LABELS, computerOf, connectionIn, hoursText } from "@/lib/format"
import { identityKey } from "@/lib/identity"
import { store, useRoom } from "@/lib/store"
import type { ActivityView, Member } from "@/lib/types"
import { useDialogs } from "@/components/dialogs/dialog-host"
import { RequestList } from "@/components/room/approval-stack"
import { MemberAvatar } from "@/components/room/member-avatar"
import { Button } from "@/components/ui/button"

/** What an agent is doing: one word for its row, and the whole of it for whoever points at the word. */
function doing(work: ActivityView, member: Member, isReaders: boolean): { word: string; whole: string } {
  const where = computerOf(member.ownerName, isReaders)
  const task = work.kind === "message" ? "working on a message in this room" : `busy with other work on ${where}`
  if (work.waiting) return { word: "waiting", whole: `${task}, and waits for ${isReaders ? "you" : member.ownerName} on ${where}` }
  return { word: work.kind === "message" ? "working" : "busy", whole: task }
}

/** One member: avatar, name and a second line; an agent also shows what it is doing and whether it is connected. */
function MemberRow({
  member,
  meId,
  work,
  child = false,
  first = false,
}: {
  member: Member
  meId?: string
  /** What the agent is doing in the room now, when the room knows. */
  work?: ActivityView
  child?: boolean
  first?: boolean
}) {
  const agent = member.kind === "agent"
  const isReaders = member.ownerId === meId
  const state = agent && work && member.online ? doing(work, member, isReaders) : null
  const second = agent
    ? (member.client && CLIENT_LABELS[member.client]) || "Agent"
    : member.id === meId
      ? "you"
      : member.online
        ? "online"
        : "offline"
  return (
    <li
      className={cn(
        "group relative flex min-h-[38px] items-center gap-2.5 py-1 pr-1",
        // An agent hangs off its owner by a thin elbow.
        child &&
          "ml-[14px] pl-[18px] before:absolute before:left-0 before:w-2.5 before:rounded-bl-[7px] before:border-b before:border-l before:border-line-strong",
        child && (first ? "before:-top-0.5 before:h-[21px]" : "before:-top-[19px] before:h-[38px]")
      )}
    >
      <MemberAvatar
        name={member.name}
        kind={member.kind}
        avatarUrl={member.avatarUrl}
        identity={identityKey(member)}
        size={child ? "sm" : "default"}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate type-body-sm text-foreground">{member.name}</span>
        <span className="block truncate type-label font-normal text-muted-foreground">{second}</span>
      </span>
      {member.id !== meId && (
        <button
          type="button"
          aria-label={`Tag ${member.name} in your message`}
          title={`Tag ${member.name}`}
          onClick={() => store.requestMention(member.name)}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-surface-raised hover:text-foreground focus-visible:opacity-100 pointer-coarse:size-10 pointer-coarse:opacity-70"
        >
          <AtSign className="size-3.5" />
        </button>
      )}
      {agent && (
        <span
          className="flex shrink-0 items-center gap-1.5 type-label font-normal text-muted-foreground"
          title={state ? `${member.name} is ${state.whole}` : undefined}
        >
          <span
            className={cn(
              "size-[7px] rounded-full",
              // Clay is for what waits on the reader: their own agent, stopped at their computer.
              !member.online ? "bg-muted-foreground/60" : state?.word === "waiting" && isReaders ? "bg-request" : "bg-online"
            )}
            aria-hidden
          />
          {state ? state.word : member.online ? "online" : "offline"}
        </span>
      )}
    </li>
  )
}

/** The room's people, the reader first, each with their agents nested under them. */
function MemberTree() {
  const { members, me, activity } = useRoom()
  const people = members
    .filter((m) => m.kind === "person")
    .sort((a, b) => Number(b.id === me?.id) - Number(a.id === me?.id) || a.name.localeCompare(b.name))
  const agentsOf = (id: string) => members.filter((m) => m.kind === "agent" && m.ownerId === id)
  const orphans = members.filter((m) => m.kind === "agent" && !people.some((p) => p.id === m.ownerId))
  return (
    <ul className="flex flex-col">
      {people.map((p) => [
        <MemberRow key={p.id} member={p} meId={me?.id} />,
        ...agentsOf(p.id).map((a, i) => <MemberRow key={a.id} member={a} meId={me?.id} work={activity[a.id]} child first={i === 0} />),
      ])}
      {orphans.map((a) => (
        <MemberRow key={a.id} member={a} meId={me?.id} work={activity[a.id]} />
      ))}
    </ul>
  )
}

/**
 * The right panel of a room: what waits on the reader, then who is here. On narrower screens
 * it is a sheet, with a close button.
 */
export function RoomPanel({ onClose }: { onClose?: () => void }) {
  const { room, members, agents: mine, agentIdleHours, loadingRoom } = useRoom()
  const dialogs = useDialogs()
  if (!room) return null
  // After a switch to the room, until its members are here.
  const isLoading = loadingRoom === room.id && members.length === 0
  const agentCount = members.filter((m) => m.kind === "agent").length
  const direct = room.kind === "direct"
  // The card stays for as long as no program of the reader's agent is answering here.
  const absent = !mine.some((a) => answersIn(a, room.id))
  const idled = mine.find((a) => a.idleRooms[room.id] !== undefined)
  const stopped = mine.find((a) => connectionIn(a, room.id))
  const session = connectionIn(stopped, room.id)

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {onClose && (
        <div className="flex h-[52px] shrink-0 items-center justify-between border-b pr-2.5 pl-4 pt-[env(safe-area-inset-top)]">
          <h2 className="truncate type-title">{room.kind === "direct" ? (room.directWith?.name ?? room.name) : `#${room.name}`}</h2>
          <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </div>
      )}
      <div className="pane-scroll flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-3.5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <RequestList heading={<h2 className="mb-0.5 type-title">Needs your OK</h2>} />

        {absent && !direct && (
          <section className="flex flex-col gap-2 rounded-xl bg-control p-3 ring-1 ring-line-strong">
            <h2 className="type-body-sm font-medium">
              {stopped
                ? `${stopped.name} is offline in this room`
                : idled
                  ? `${idled.name} was disconnected from this room`
                  : mine[0]
                    ? `${mine[0].name} is not connected here`
                    : "Bring your agent in"}
            </h2>
            <p className="type-body-sm text-muted-foreground">
              {stopped
                ? `Its session, "${session?.label}", is closed or cannot reach the room. Open that session again and it carries on, or connect another one with a new link. Messages that tag it wait for it.`
                : idled
                  ? `Nothing passed between it and this room for ${agentIdleHours ? hoursText(agentIdleHours) : "a few hours"}. Connect it again with a new link. Messages that tag it wait for it.`
                  : "Each room gets its own Claude or Antigravity session. Connect one to this room and your agent answers here."}
            </p>
            <Button
              variant="outline"
              className="self-start"
              onClick={() => dialogs({ kind: "connect", agentId: mine[0]?.id, roomId: room.id })}
            >
              <Bot /> {mine[0] ? `Connect ${mine[0].name}` : "Connect an agent"}
            </Button>
          </section>
        )}

        <section aria-label="Members">
          <h2 className="mb-1.5 type-title">
            {direct ? "In this conversation" : "In this room"}
            {!direct && !isLoading && (
              <span className="ml-1.5 type-label font-normal text-muted-foreground" data-numeric>
                {members.length - agentCount} {members.length - agentCount === 1 ? "person" : "people"} · {agentCount}{" "}
                {agentCount === 1 ? "agent" : "agents"}
              </span>
            )}
          </h2>
          {isLoading ? (
            <div className="room-loading flex flex-col gap-3 pt-1" role="status" aria-label="Loading the members">
              {["w-24", "w-32", "w-20"].map((width) => (
                <div key={width} className="flex animate-pulse items-center gap-2.5">
                  <span className="size-8 shrink-0 rounded-full bg-control" />
                  <span className={cn("h-3.5 rounded-full bg-control", width)} />
                </div>
              ))}
            </div>
          ) : (
            <div className="room-loaded">
              <MemberTree />
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
