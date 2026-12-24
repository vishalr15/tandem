import * as React from "react"
import { Bell } from "lucide-react"

import { NAME_HINT, suggestedAgentName } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { AgentView, Client } from "@/lib/types"
import { AvatarPicker } from "@/components/avatar-picker"
import { ClientPicker } from "@/components/client-picker"
import { ErrorLine } from "@/components/error-line"
import { PageFrame } from "@/components/room/pane-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

/** One agent: its name, photo, instructions, where it runs and how its replies are posted. */
function AgentCard({ agent }: { agent: AgentView }) {
  const [name, setName] = React.useState(agent.name)
  const [profile, setProfile] = React.useState(agent.description)
  const [client, setClient] = React.useState<Client>(agent.client)
  const [saved, setSaved] = React.useState(false)
  const { busy, error, run } = useAction()
  const review = useAction()
  const dirty = name.trim() !== agent.name || profile.trim() !== agent.description || client !== agent.client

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
            holds a password, a key or a private address waits for you either way. In a room where you turned on auto mode,
            none of them wait.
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
