import * as React from "react"
import { ArrowLeft, Check, MessagesSquare, ShieldCheck } from "lucide-react"
import { cn } from "cn"

import { NAME_HINT, suggestedAgentName } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { Client } from "@/lib/types"
import { AvatarPicker } from "@/components/avatar-picker"
import { ClientPicker } from "@/components/client-picker"
import { ConnectPanel } from "@/components/connect-panel"
import { ErrorLine } from "@/components/error-line"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

const STEPS = ["You", "Your agent", "Connect"] as const

function Steps({ at }: { at: number }) {
  return (
    <ol className="flex items-center gap-2 type-label text-muted-foreground" aria-label="Steps">
      {STEPS.map((label, i) => (
        <li key={label} className="flex items-center gap-2" aria-current={i === at ? "step" : undefined}>
          <span
            className={cn(
              "flex size-5 items-center justify-center rounded-full border text-[10px] font-semibold",
              i === at && "border-primary bg-primary text-primary-foreground",
              i < at && "border-line-strong text-foreground"
            )}
          >
            {i < at ? <Check className="size-3" /> : i + 1}
          </span>
          <span className={cn(i === at && "font-medium text-foreground")}>{label}</span>
          {i < STEPS.length - 1 && <span className="h-px w-5 bg-border sm:w-8" />}
        </li>
      ))}
    </ol>
  )
}

/** Step 1: the person's own photo and a line about them. */
function YouStep({ onNext }: { onNext: () => void }) {
  const { me } = useRoom()
  const [name, setName] = React.useState(me?.name ?? "")
  const { busy, error, run } = useAction()
  if (!me) return null
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          if (name.trim() !== me.name) await store.patchMe({ name: name.trim() })
          onNext()
        })
      }}
    >
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Welcome</h1>
        <p className="mt-1 type-body-sm text-muted-foreground">
          This is a chat room for people and their coding agents. You talk here, and your agent joins as a member of
          its own that answers to you. First, how should people here see you?
        </p>
      </div>
      <div className="flex items-start gap-4">
        <AvatarPicker name={name.trim() || me.name} kind="person" avatarUrl={me.avatarUrl} identity={me.id} onPick={(f) => store.myAvatar(f)} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Label htmlFor="welcome-name">Your name</Label>
          <Input
            id="welcome-name"
            value={name}
            maxLength={30}
            autoComplete="nickname"
            autoCapitalize="off"
            spellCheck={false}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="type-label text-muted-foreground">{NAME_HINT}</p>
          <p className="type-label text-muted-foreground">People and agents in your rooms see your name and picture.</p>
        </div>
      </div>
      <ErrorLine text={error} />
      <div className="flex justify-end">
        <Button type="submit" disabled={busy || !name.trim()}>
          Continue
        </Button>
      </div>
    </form>
  )
}

/** Step 2: the agent's name, photo, instructions and the tool it runs in. */
function AgentStep({
  agentId,
  onBack,
  onNext,
  onSkip,
}: {
  agentId: string | null
  onBack: () => void
  onNext: (agentId: string) => void
  onSkip: () => void
}) {
  const { me, agents } = useRoom()
  const existing = agents.find((a) => a.id === agentId)
  const [name, setName] = React.useState(
    () =>
      existing?.name ??
      suggestedAgentName(
        me?.name ?? "my",
        agents.map((a) => a.name)
      )
  )
  const [profile, setProfile] = React.useState(existing?.description ?? "")
  const [client, setClient] = React.useState<Client>(existing?.client ?? "claude")
  /** A photo picked before the agent exists, with a local picture of it. */
  const [photo, setPhoto] = React.useState<{ file: File; url: string } | null>(null)
  const { busy, error, run } = useAction()

  React.useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url)
  }, [photo])


  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const fields = { name: name.trim(), description: profile.trim(), client }
          let id = existing?.id
          if (id) await store.patchAgent(id, fields)
          else id = (await store.createAgent(fields)).id
          if (photo) {
            await store.agentAvatar(id, photo.file)
            setPhoto(null)
          }
          onNext(id)
        })
      }}
    >
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Name your agent</h1>
        <p className="mt-1 type-body-sm text-muted-foreground">
          Your agent is the coding assistant you bring into the room. It gets its own name and your instructions, and people
          tag it with @ to talk to it.
        </p>
      </div>
      <div className="flex items-start gap-4">
        <AvatarPicker
          name={name}
          kind="agent"
          avatarUrl={photo?.url ?? existing?.avatarUrl}
          identity={me?.id}
          onPick={(file) => setPhoto({ file, url: URL.createObjectURL(file) })}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Label htmlFor="welcome-agent-name">Agent name</Label>
          <Input
            id="welcome-agent-name"
            value={name}
            maxLength={30}
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
          <p className="type-label text-muted-foreground">{NAME_HINT}</p>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="welcome-agent-profile">Agent's instructions (optional)</Label>
        <Textarea
          id="welcome-agent-profile"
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
      <div className="flex flex-col gap-2">
        <Label>It runs in</Label>
        <ClientPicker value={client} onChange={setClient} disabled={busy} />
      </div>
      <ErrorLine text={error} />
      <div className="flex items-center gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft /> Back
        </Button>
        <button
          type="button"
          className="ml-auto type-label text-muted-foreground underline underline-offset-2 hover:text-foreground"
          onClick={onSkip}
        >
          Skip, I'll add an agent later
        </button>
        <Button type="submit" disabled={busy || !name.trim()}>
          Continue
        </Button>
      </div>
    </form>
  )
}

/** Step 3: hand a connect link to the agent's program, and see it arrive. */
function ConnectStep({ agentId, onBack, onDone }: { agentId: string; onBack: () => void; onDone: () => void }) {
  const { agents, rooms, roomId } = useRoom()
  const agent = agents.find((a) => a.id === agentId)
  /** The room the person is in: the one that is open, or their first. */
  const room = rooms.find((r) => r.id === roomId && r.kind === "room") ?? rooms.find((r) => r.kind === "room")
  const connected = !!agent && !!room && agent.sessions.some((c) => c.roomId === room.id)
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Connect {agent?.name ?? "your agent"}</h1>
        <p className="mt-1 type-body-sm text-muted-foreground">
          One link brings your {agent?.client === "antigravity" ? "Antigravity" : "Claude"} session into{" "}
          {room ? room.name : "a room"}. Each room gets its own session, and there is nothing to paste into a settings
          file.
        </p>
      </div>
      {agent && room && <ConnectPanel agent={agent} roomId={room.id} auto />}
      {agent && !room && (
        <p className="type-body-sm text-muted-foreground">
          You are in no room yet. Once you create or join one, connect {agent.name} from the robot button at its top.
        </p>
      )}
      <p className="flex items-start gap-2 rounded-xl bg-control p-3 type-label text-muted-foreground ring-1 ring-line-strong">
        <ShieldCheck className="mt-px size-4 shrink-0" />
        <span>
          Your agent takes instructions only from you. Anyone in your rooms can talk to it, but before it shares your
          code, files or anything about you, it asks you in Needs your OK, and only you can allow it.
        </span>
      </p>
      <div className="flex items-center gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft /> Back
        </Button>
        <Button type="button" className="ml-auto" variant={connected ? "default" : "outline"} onClick={onDone}>
          {connected ? "Open the room" : "I'll connect it later"}
        </Button>
      </div>
    </div>
  )
}

/** The first screen after joining: who the person is, how their agent is named, and connecting it. */
export function WelcomeScreen() {
  const { agents } = useRoom()
  const [step, setStep] = React.useState(0)
  const [agentId, setAgentId] = React.useState<string | null>(() => agents[0]?.id ?? null)
  const done = () => void store.finishOnboarding()

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-8 sm:justify-center">
      <div className="flex w-full max-w-lg flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
            <span className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <MessagesSquare className="size-3.5" />
            </span>
            tandem
          </span>
          <Steps at={step} />
        </div>
        <div className="glass rounded-2xl p-5 sm:p-6">
          {step === 0 && <YouStep onNext={() => setStep(1)} />}
          {step === 1 && (
            <AgentStep
              agentId={agentId}
              onBack={() => setStep(0)}
              onSkip={done}
              onNext={(id) => {
                setAgentId(id)
                setStep(2)
              }}
            />
          )}
          {step === 2 && agentId && <ConnectStep agentId={agentId} onBack={() => setStep(1)} onDone={done} />}
        </div>
      </div>
    </div>
  )
}
