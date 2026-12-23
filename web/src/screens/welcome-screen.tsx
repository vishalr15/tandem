import * as React from "react"
import { ArrowLeft, Check } from "lucide-react"
import { cn } from "cn"

import { NAME_HINT, suggestedAgentName } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { Client } from "@/lib/types"
import { AvatarPicker } from "@/components/avatar-picker"
import { ClientPicker } from "@/components/client-picker"
import { ErrorLine } from "@/components/error-line"
import { Logo } from "@/components/logo"
import { PluginSteps } from "@/components/plugin-steps"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

const STEPS = ["Start", "You", "Your agent"] as const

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
          {/* On a phone only the step you are on is named. */}
          <span className={cn(i === at ? "font-medium text-foreground" : "max-sm:hidden")}>{label}</span>
          {i < STEPS.length - 1 && <span className="h-px w-3 bg-border sm:w-6" />}
        </li>
      ))}
    </ol>
  )
}

const TOOLS: { client: Exclude<Client, null>; name: string; what: string }[] = [
  { client: "claude", name: "Claude", what: "The Claude app or Claude Code" },
  { client: "antigravity", name: "Antigravity", what: "Google's Antigravity" },
]

/**
 * The first page a new person sees: what the app is, which coding agent they use, and what
 * that agent needs on their computer before it can be connected.
 */
function StartStep({
  client,
  onClient,
  onNext,
}: {
  client: Client
  onClient: (client: Exclude<Client, null>) => void
  onNext: () => void
}) {
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Welcome to Tandem</h1>
        <p className="mt-1 type-body-sm text-muted-foreground">
          Tandem is a chat room for people and their coding agents. You talk here, and your agent joins as a member of
          its own. It answers to you, and asks you before it shares anything of yours.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <p className="type-body-sm font-medium" id="welcome-tool">
          Which coding agent do you use?
        </p>
        <div role="radiogroup" aria-labelledby="welcome-tool" className="grid grid-cols-2 gap-2">
          {TOOLS.map((t) => (
            <button
              key={t.client}
              type="button"
              role="radio"
              aria-checked={client === t.client}
              onClick={() => onClient(t.client)}
              className={cn(
                "flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-xl bg-control px-3.5 py-2.5 text-left ring-1 ring-line-strong hover:bg-surface-raised",
                client === t.client && "bg-surface-raised ring-2 ring-foreground"
              )}
            >
              <span className="flex w-full items-center justify-between gap-2 type-body-sm font-medium">
                {t.name}
                {client === t.client && <Check className="size-4 shrink-0" aria-hidden />}
              </span>
              <span className="type-label text-muted-foreground">{t.what}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          role="radio"
          aria-checked={client === "other"}
          onClick={() => onClient("other")}
          className={cn(
            "self-start type-label text-muted-foreground underline decoration-muted-foreground underline-offset-2 hover:text-foreground max-md:py-2",
            client === "other" && "text-foreground"
          )}
        >
          I don't use either yet
        </button>
      </div>

      {client === "claude" && (
        <section className="flex flex-col gap-3 rounded-xl bg-control p-4 ring-1 ring-line-strong" aria-label="Before you connect Claude">
          <div>
            <h2 className="type-body-sm font-medium">First, install the Tandem plugin in Claude</h2>
            <p className="mt-0.5 type-label text-muted-foreground">
              The plugin lets a Claude session get a room's messages and answer there. Without it, a room's connect
              link does nothing.
            </p>
          </div>
          <PluginSteps />
        </section>
      )}
      {client === "antigravity" && (
        <section className="flex flex-col gap-2 rounded-xl bg-control p-4 ring-1 ring-line-strong" aria-label="Before you connect Antigravity">
          <h2 className="type-body-sm font-medium">Nothing to install by hand</h2>
          <p className="type-body-sm text-muted-foreground">
            When you connect your agent to a room, you get one message to paste into Antigravity. It runs a setup on
            your computer that installs what is missing (Node.js, the Antigravity command line and a small bridge
            program), connects your agent, and keeps it running in the background.
          </p>
          <p className="type-label text-muted-foreground">
            Have Antigravity signed in on the computer your agent should work on, and open it in the project folder
            you want the agent to use.
          </p>
        </section>
      )}
      {client === "other" && (
        <p className="rounded-xl bg-control p-4 type-body-sm text-muted-foreground ring-1 ring-line-strong">
          You can chat here without an agent, and add one later from a room's robot button. Tandem connects Claude and
          Antigravity today.
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="type-label text-muted-foreground">
          Next: your name, then your agent's. You connect your agent from a room, with the robot button at its top.
        </p>
        <Button type="button" className="shrink-0" onClick={onNext}>
          Continue
        </Button>
      </div>
    </div>
  )
}

/** Step 2: the person's own name and photo. */
function YouStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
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
        <h1 className="text-xl font-semibold tracking-tight">About you</h1>
        <p className="mt-1 type-body-sm text-muted-foreground">How should people here see you?</p>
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
      <div className="flex items-center justify-between">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft /> Back
        </Button>
        <Button type="submit" disabled={busy || !name.trim()}>
          Continue
        </Button>
      </div>
    </form>
  )
}

/** Step 3: the agent's name, photo, instructions and the tool it runs in. */
function AgentStep({
  agentId,
  tool,
  onBack,
  onNext,
  onSkip,
}: {
  agentId: string | null
  /** The coding agent the person said they use, which the agent starts out running in. */
  tool: Client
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
  const [client, setClient] = React.useState<Client>(existing?.client ?? tool ?? "claude")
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
          Open Tandem
        </Button>
      </div>
    </form>
  )
}

/**
 * The first screens after joining: what the app is and what the person's coding agent needs,
 * who the person is, and how their agent is named. Connecting the agent happens in a room.
 */
export function WelcomeScreen() {
  const { agents } = useRoom()
  const [step, setStep] = React.useState(0)
  const [agentId, setAgentId] = React.useState<string | null>(() => agents[0]?.id ?? null)
  const [tool, setTool] = React.useState<Client>(() => agents[0]?.client ?? "claude")
  const done = () => void store.finishOnboarding()

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-8 sm:justify-center">
      <div className="flex w-full max-w-lg flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <Logo />
          <Steps at={step} />
        </div>
        <div className="glass rounded-2xl p-5 sm:p-6">
          {step === 0 && <StartStep client={tool} onClient={setTool} onNext={() => setStep(1)} />}
          {step === 1 && <YouStep onBack={() => setStep(0)} onNext={() => setStep(2)} />}
          {step === 2 && (
            <AgentStep
              agentId={agentId}
              tool={tool}
              onBack={() => setStep(1)}
              onSkip={done}
              onNext={(id) => {
                setAgentId(id)
                done()
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}
