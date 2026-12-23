import * as React from "react"
import { Check, Loader2 } from "lucide-react"

import { api } from "@/lib/api"
import { connectionIn, hoursText, NAME_HINT, suggestedAgentName } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { AgentView } from "@/lib/types"
import { ConnectInstructions } from "@/components/connect-instructions"
import { CopyField } from "@/components/copy-field"
import { ErrorLine } from "@/components/error-line"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface ConnectAnswer {
  link: string
  name: string
  expiresInMinutes: number
}

/**
 * Makes a link that connects the person's agent, or a first agent it creates, to one room,
 * shows how to hand the link to the agent's program, and says when the program has used it.
 */
export function ConnectPanel({
  agent,
  roomId,
  auto = false,
}: {
  agent?: AgentView
  /** The room the link connects to. */
  roomId: string
  /** Make the link as soon as the panel shows, without a button press. */
  auto?: boolean
}) {
  const { me, agents, rooms, agentIdleHours } = useRoom()
  const roomName = rooms.find((r) => r.id === roomId)?.name ?? "this room"
  const [link, setLink] = React.useState<ConnectAnswer | null>(null)
  /** The agent's connections when the link was made: a new one to this room means the link was used. */
  const [before, setBefore] = React.useState<string[]>([])
  const [name, setName] = React.useState(() =>
    suggestedAgentName(
      me?.name ?? "my",
      agents.map((a) => a.name)
    )
  )
  const { busy, error, run } = useAction()
  const current = link
    ? agents.find((a) => a.name === link.name)
    : agent
      ? (agents.find((a) => a.id === agent.id) ?? agent)
      : undefined
  const holder = connectionIn(current, roomId)
  const connected = !!link && !!holder && !before.includes(holder.id)

  const makeLink = React.useCallback(
    (known: AgentView) =>
      run(async () => {
        setBefore(known.sessions.map((s) => s.id))
        setLink(await api<ConnectAnswer>("POST", "/api/agents/connect", { name: known.name, room: roomId }))
      }),
    [run, roomId]
  )

  const started = React.useRef(false)
  React.useEffect(() => {
    if (!auto || !agent || started.current) return
    started.current = true
    void makeLink(agent)
  }, [auto, agent, makeLink])

  if (link) {
    return (
      <div className="flex flex-col gap-3">
        <p className="type-body-sm text-muted-foreground">
          Give this to the session that should answer in {roomName}. It works once, for the next{" "}
          {link.expiresInMinutes} minutes.
        </p>
        {current?.client !== "antigravity" && <CopyField text={link.link} label="Copy link" />}
        <ConnectInstructions link={link.link} client={current?.client ?? null} />
        <p className="flex items-center gap-2 type-body-sm" aria-live="polite">
          {connected ? (
            <>
              <Check className="size-4 text-online" /> {link.name} is connected to {roomName}
              {agentIdleHours > 0 && `, until ${hoursText(agentIdleHours)} pass with no activity`}
            </>
          ) : (
            <>
              <Loader2 className="size-4 animate-spin text-muted-foreground" /> Waiting for {link.name} to connect…
            </>
          )}
        </p>
        <ErrorLine text={error} />
        {current && (
          <button
            type="button"
            disabled={busy}
            className="self-start type-label text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => void makeLink(current)}
          >
            Make a new link
          </button>
        )}
      </div>
    )
  }

  if (current) {
    return (
      <div className="flex flex-col gap-3">
        <p className="type-body-sm text-muted-foreground">
          {holder
            ? `${current.name} answers in ${roomName} from "${holder.label}". A new link moves this room to another session, and that one stops answering here.`
            : `A connect link brings one Claude or Antigravity session into ${roomName} as ${current.name}. That session gets this room's messages only.`}
        </p>
        <ErrorLine text={error} />
        <Button type="button" className="self-start" disabled={busy} onClick={() => void makeLink(current)}>
          {busy && <Loader2 className="animate-spin" />} Make a connect link
        </Button>
      </div>
    )
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const created = await store.createAgent({ name: name.trim() })
          setBefore([])
          setLink(await api<ConnectAnswer>("POST", "/api/agents/connect", { name: created.name, room: roomId }))
        })
      }}
    >
      <Label htmlFor="connect-name">Your agent's name</Label>
      <Input
        id="connect-name"
        value={name}
        maxLength={30}
        autoCapitalize="off"
        spellCheck={false}
        onChange={(e) => setName(e.target.value)}
      />
      <p className="type-label text-muted-foreground">{NAME_HINT}</p>
      <ErrorLine text={error} />
      <Button type="submit" className="self-start" disabled={busy || !name.trim()}>
        Create and connect
      </Button>
    </form>
  )
}
