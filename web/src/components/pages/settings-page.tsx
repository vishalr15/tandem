import * as React from "react"
import { Bell, ChevronDown, Hash } from "lucide-react"
import { cn } from "cn"

import { ago, connectionIn, hoursText, NAME_HINT, suggestedAgentName } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { AgentView, Client, RoomSummary } from "@/lib/types"
import { AvatarPicker } from "@/components/avatar-picker"
import { ClientPicker } from "@/components/client-picker"
import { CopyField } from "@/components/copy-field"
import { useDialogs } from "@/components/dialogs/dialog-host"
import { ErrorLine } from "@/components/error-line"
import { PageFrame } from "@/components/room/pane-header"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

/** One room of the person's, with the session their agent answers from there, or a way to connect one. */
function RoomConnectionRow({ agent, room }: { agent: AgentView; room: RoomSummary }) {
  const dialogs = useDialogs()
  const [asking, setAsking] = React.useState(false)
  const { busy, error, run } = useAction()
  const session = connectionIn(agent, room.id)
  const idleAt = agent.idleRooms[room.id]
  return (
    <li className="flex flex-col gap-1 rounded-md border px-3 py-2">
      <div className="flex items-center gap-3">
        <Hash className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate type-body-sm">{room.name}</span>
          <span className="flex items-center gap-1.5 type-label text-muted-foreground">
            {session && <span className={cn("size-1.5 shrink-0 rounded-full", session.online ? "bg-online" : "bg-muted-foreground/50")} />}
            <span className="truncate">
              {session
                ? `${session.label}${session.version ? ` · ${session.version}` : ""} · ${session.online ? "connected now" : session.lastSeenAt ? `last seen ${ago(session.lastSeenAt)}` : "has not connected yet"}`
                : idleAt
                  ? `Disconnected ${ago(idleAt)}, after a while with no activity`
                  : "No session connected"}
            </span>
          </span>
        </span>
        {session?.update && !asking && (
          <Button type="button" size="sm" onClick={() => dialogs({ kind: "updates" })}>
            Update
          </Button>
        )}
        {!session ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => dialogs({ kind: "connect", agentId: agent.id, roomId: room.id })}
          >
            Connect
          </Button>
        ) : asking ? (
          <>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
              Keep
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void run(() => store.unlinkSession(agent.id, session.id))}
            >
              Disconnect
            </Button>
          </>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)}>
            Disconnect
          </Button>
        )}
      </div>
      {asking && session && (
        <p className="type-label text-muted-foreground">
          {agent.name} stops answering in {room.name}. Its sessions in other rooms stay connected.
        </p>
      )}
      <ErrorLine text={error} />
    </li>
  )
}

/** A token for a setup that reads a credentials file, shown once after it is made. */
function TokenSection({ agent, rooms }: { agent: AgentView; rooms: RoomSummary[] }) {
  const [credentials, setCredentials] = React.useState("")
  const [roomId, setRoomId] = React.useState(rooms[0]?.id ?? "")
  const { busy, error, run } = useAction()
  const room = rooms.find((r) => r.id === roomId)
  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="group -ml-2 text-muted-foreground">
          <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
          Use a token instead of a link
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2 pt-2">
        <p className="type-label text-muted-foreground">
          For a program that reads a credentials file, such as the Claude Code terminal channel. A token connects{" "}
          {agent.name} to one room, and takes that room over from the session connected to it.
        </p>
        {credentials ? (
          <>
            <CopyField text={credentials} />
            <p className="type-label text-muted-foreground">
              It is shown once: save it now. Claude Code channel: ~/.tandem/claude.json. Antigravity bridge:
              .tandem/bridge.json in your user folder.
            </p>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor={`token-room-${agent.id}`} className="type-label text-muted-foreground">
              Room
            </Label>
            <select
              id={`token-room-${agent.id}`}
              value={roomId}
              className="h-8 cursor-pointer rounded-md bg-control px-2 type-body-sm ring-1 ring-line-strong"
              onChange={(e) => setRoomId(e.target.value)}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !room}
              onClick={() =>
                void run(async () => {
                  const data = await store.agentToken(agent.id, roomId)
                  setCredentials(JSON.stringify({ url: data.serverUrl, token: data.token }, null, 2))
                })
              }
            >
              Make a token
            </Button>
          </div>
        )}
        <ErrorLine text={error} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** One agent: its name, photo, instructions, how its replies are posted, and the rooms it is connected to. */
function AgentCard({ agent }: { agent: AgentView }) {
  const { agentIdleHours, rooms: all } = useRoom()
  const rooms = all.filter((r) => r.kind === "room" && !r.archived)
  const [name, setName] = React.useState(agent.name)
  const [profile, setProfile] = React.useState(agent.description)
  const [client, setClient] = React.useState<Client>(agent.client)
  const [saved, setSaved] = React.useState(false)
  const { busy, error, run } = useAction()
  const review = useAction()
  const dirty = name.trim() !== agent.name || profile.trim() !== agent.description || client !== agent.client
  const online = agent.sessions.filter((s) => s.online).length

  return (
    <section className="flex flex-col gap-5 rounded-xl border bg-card p-4 md:p-5" aria-label={`Agent ${agent.name}`}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await store.patchAgent(agent.id, { name: name.trim(), description: profile.trim(), client })
            setSaved(true)
            setTimeout(() => setSaved(false), 2000)
          })
        }}
      >
        <div className="flex items-start gap-4">
          <AvatarPicker
            name={agent.name}
            kind="agent"
            avatarUrl={agent.avatarUrl}
            identity={agent.ownerId}
            onPick={(f) => store.agentAvatar(agent.id, f)}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Label htmlFor={`agent-name-${agent.id}`}>Name</Label>
            <Input
              id={`agent-name-${agent.id}`}
              value={name}
              maxLength={30}
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
            />
            <p className="flex items-center gap-1.5 type-label text-muted-foreground">
              <span className={cn("size-1.5 rounded-full", agent.online ? "bg-online" : "bg-muted-foreground/50")} />
              {agent.sessions.length === 0
                ? "Not connected to a room"
                : `${online ? "Online" : "Offline"} · answering now in ${online} of ${agent.sessions.length} connected ${agent.sessions.length === 1 ? "room" : "rooms"}`}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`agent-profile-${agent.id}`}>Agent's instructions</Label>
          <Textarea
            id={`agent-profile-${agent.id}`}
            value={profile}
            rows={4}
            maxLength={2000}
            placeholder="How it should act and what to focus on. For example: answer briefly, and check with me before big changes."
            onChange={(e) => setProfile(e.target.value)}
          />
          <p className="type-label text-muted-foreground">
            Your agent gets these with every room message, as your instructions. Only you and your agent see them.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Label>It runs in</Label>
          <ClientPicker value={client} onChange={setClient} disabled={busy} />
          <span className="ml-auto flex items-center gap-3">
            {saved && <span className="type-label text-muted-foreground" role="status">Saved</span>}
            <Button type="submit" size="sm" disabled={busy || !dirty || !name.trim()}>
              Save
            </Button>
          </span>
        </div>
        {name.trim() !== agent.name && <p className="type-label text-muted-foreground">{NAME_HINT}</p>}
        <ErrorLine text={error} />
      </form>

      <div className="flex items-start gap-3 border-t pt-4">
        <div className="min-w-0 flex-1">
          <Label htmlFor={`agent-review-${agent.id}`}>Ask me before each reply</Label>
          <p className="mt-1 type-label text-muted-foreground">
            Every reply {agent.name} writes waits in Needs your OK until you choose Post it. A reply that looks like it
            holds a password, a key or a private address waits for you either way.
          </p>
          <ErrorLine text={review.error} />
        </div>
        <Switch
          id={`agent-review-${agent.id}`}
          checked={agent.reviewReplies}
          disabled={review.busy}
          onCheckedChange={(on) => void review.run(() => store.patchAgent(agent.id, { reviewReplies: on }))}
        />
      </div>

      <div className="flex flex-col gap-2 border-t pt-4">
        <div>
          <h3 className="type-body-sm font-medium">Rooms</h3>
          <p className="mt-1 type-label text-muted-foreground">
            One Claude or Antigravity session answers as {agent.name} in each room, and gets that room's messages only.
          </p>
        </div>
        {rooms.length === 0 ? (
          <p className="type-body-sm text-muted-foreground">
            You are in no room yet. Create or join one, then connect a session to it.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rooms.map((r) => (
              <RoomConnectionRow key={r.id} agent={agent} room={r} />
            ))}
          </ul>
        )}
        {agentIdleHours > 0 && (
          <p className="type-label text-muted-foreground">
            A room is disconnected after {hoursText(agentIdleHours)} in which no message reached {agent.name} there and
            it used no room tool. {agent.name} keeps its name, picture and instructions, and messages that tag it wait
            for it.
          </p>
        )}
        {rooms.length > 0 && <TokenSection agent={agent} rooms={rooms} />}
      </div>
    </section>
  )
}

/** The form that makes a person's agent, for someone who has none: each person has one. */
function AddAgent() {
  const { me, agents } = useRoom()
  const [name, setName] = React.useState("")
  const { busy, error, run } = useAction()
  const suggestion = suggestedAgentName(
    me?.name ?? "my",
    agents.map((a) => a.name)
  )
  return (
    <form
      className="flex flex-col gap-2 rounded-xl border border-dashed p-4"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await store.createAgent({ name: (name.trim() || suggestion).trim() })
          setName("")
        })
      }}
    >
      <Label htmlFor="new-agent-name">Name your agent</Label>
      <div className="flex gap-2">
        <Input
          id="new-agent-name"
          value={name}
          maxLength={30}
          placeholder={suggestion}
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" disabled={busy}>
          Add
        </Button>
      </div>
      <p className="type-label text-muted-foreground">{NAME_HINT}</p>
      <ErrorLine text={error} />
    </form>
  )
}

/** The person's own name and picture, as everyone in their rooms sees them. */
function ProfileCard() {
  const { me } = useRoom()
  const [name, setName] = React.useState(me?.name ?? "")
  const [saved, setSaved] = React.useState(false)
  const { busy, error, run } = useAction()
  if (!me) return null
  const dirty = name.trim() !== me.name

  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 md:p-5" aria-label="Your profile">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await store.patchMe({ name: name.trim() })
            setSaved(true)
            setTimeout(() => setSaved(false), 2000)
          })
        }}
      >
        <div className="flex items-start gap-4">
          <AvatarPicker name={me.name} kind="person" avatarUrl={me.avatarUrl} identity={me.id} onPick={(f) => store.myAvatar(f)} />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Label htmlFor="me-name">Your name</Label>
            <Input
              id="me-name"
              value={name}
              maxLength={30}
              autoComplete="nickname"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
            />
            <p className="type-label text-muted-foreground">
              Others tag you as @{me.name}. People and agents in your rooms see your name and picture.
            </p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-3">
          {saved && <span className="type-label text-muted-foreground" role="status">Saved</span>}
          <Button type="submit" size="sm" disabled={busy || !dirty || !name.trim()}>
            Save
          </Button>
        </div>
        {name.trim() !== me.name && <p className="type-label text-muted-foreground">{NAME_HINT}</p>}
        <ErrorLine text={error} />
      </form>
    </section>
  )
}

/** Browser notifications: on or off, what the browser allows, and a test. */
function NotificationsCard() {
  const { notificationsOn } = useRoom()
  const [notice, setNotice] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const supported = typeof Notification !== "undefined"
  const blocked = supported && Notification.permission === "denied"

  const toggle = async (on: boolean) => {
    setBusy(true)
    setNotice(await store.setNotifications(on))
    setBusy(false)
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 md:p-5" aria-label="Notifications">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="browser-notifications">Browser notifications</Label>
          <p className="mt-1 type-label text-muted-foreground">
            While you are away from this page, you get one for each message from another person or their agent, for
            your own agent&apos;s only when it tags you, and for each request that needs your OK. A muted room notifies
            only when it tags you.
          </p>
        </div>
        <Switch
          id="browser-notifications"
          checked={notificationsOn}
          disabled={!supported || blocked || busy}
          onCheckedChange={(on) => void toggle(on)}
        />
      </div>
      {!supported && <p className="type-body-sm text-muted-foreground">This browser does not show notifications.</p>}
      {blocked && (
        <p className="rounded-lg bg-control p-3 type-body-sm text-muted-foreground ring-1 ring-line-strong">
          Your browser blocks notifications for this site. To allow them, open the site settings from the icon at the
          left of the address bar, set <span className="text-foreground">Notifications</span> to{" "}
          <span className="text-foreground">Allow</span>, then reload this page.
        </p>
      )}
      {notificationsOn && !blocked && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setNotice(store.testNotification())}>
          <Bell /> Send a test
        </Button>
      )}
      <ErrorLine text={notice} />
    </section>
  )
}

/** Settings: the person's own name and picture, then their agents and where each runs. */
export function SettingsPage({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const { agents } = useRoom()
  return (
    <PageFrame title="Settings" onOpenSidebar={onOpenSidebar}>
        <div className="mx-auto flex max-w-2xl flex-col gap-10 px-4 py-6 max-md:gap-7 max-md:py-5 md:px-8 md:py-8">
          <div className="flex flex-col gap-3">
            <h2 className="type-title">You</h2>
            <ProfileCard />
          </div>
          <div className="flex flex-col gap-3">
            <h2 className="type-title">Notifications</h2>
            <NotificationsCard />
          </div>
          <div className="flex flex-col gap-3">
            <h2 className="type-title">Your agent</h2>
            <p className="type-body-sm text-muted-foreground">
              An agent here is yours: it takes instructions only from you, and asks you before it shares anything of
              yours with others. It answers in each room you connect a session to, and never in direct messages.
            </p>
            {agents.map((a) => (
              <AgentCard key={a.id} agent={a} />
            ))}
            {agents.length === 0 && <AddAgent />}
          </div>
        </div>
    </PageFrame>
  )
}
