import * as React from "react"
import { Check, Loader2 } from "lucide-react"

import { CLAUDE_UPDATE_PROMPT } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { AgentView, UpdateNeeded } from "@/lib/types"
import { ClientPicker } from "@/components/client-picker"
import { Command } from "@/components/command-line"
import { ConnectPanel } from "@/components/connect-panel"
import { ErrorLine } from "@/components/error-line"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/** One program of the reader's agent that is older than the newest. */
export interface Outdated {
  agent: AgentView
  update: UpdateNeeded
}

/** The programs of the reader's agents that need an update, whether a session is connected through them or not. */
export function outdatedOf(agents: AgentView[]): Outdated[] {
  return agents.flatMap((agent) => agent.updates.map((update) => ({ agent, update })))
}

const versionOf = (from: string | null) => (from ? `version ${from}` : "an older version")

/**
 * Connects a session to a room from inside the notice, for a program with none connected: the
 * room hears a program's new version from a session it speaks through.
 */
function Reconnect({ agent, roomId }: { agent: AgentView; roomId?: string | null }) {
  const { rooms, roomId: openId } = useRoom()
  const choices = rooms.filter((r) => r.kind === "room" && !r.archived)
  const [target, setTarget] = React.useState(
    () => roomId ?? (choices.some((r) => r.id === openId) ? openId : choices[0]?.id) ?? ""
  )
  if (!target) return null
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-control p-3 ring-1 ring-line-strong">
      {choices.length > 1 && (
        <label className="flex items-center gap-2 type-label text-muted-foreground">
          Room
          <select
            value={target}
            className="h-8 min-w-0 flex-1 cursor-pointer rounded-md bg-control px-2 type-body-sm text-foreground ring-1 ring-line-strong"
            onChange={(e) => setTarget(e.target.value)}
          >
            {choices.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <ConnectPanel key={target} agent={agent} roomId={target} />
    </div>
  )
}

/**
 * Where the agent runs, for one with no session connected: the room goes by what its owner
 * says here, and shows the steps for that program. "Other" is for an agent that runs in
 * neither, which has nothing to update.
 */
function WhereItRuns({ agent }: { agent: AgentView }) {
  const { busy, error, run } = useAction()
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="type-body-sm font-medium">{agent.name} runs in</span>
        <ClientPicker value={agent.client} disabled={busy} onChange={(client) => void run(() => store.patchAgent(agent.id, { client }))} />
      </div>
      <p className="type-label text-muted-foreground">
        Pick Antigravity or Claude to see the steps for it. Other is for an agent that runs in neither: it has nothing to update.
      </p>
      <ErrorLine text={error} />
    </section>
  )
}

/** The Claude plugin: Claude updates it, from two commands its person runs. */
function ClaudeUpdate({ list }: { list: Outdated[] }) {
  const { rooms } = useRoom()
  const first = list[0]!
  const where = list.flatMap((o) => rooms.find((r) => r.id === o.update.roomId)?.name ?? [])
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="type-body-sm font-medium">The Tandem plugin in Claude</h3>
      <p className="type-body-sm text-muted-foreground">
        {where.length
          ? `${first.agent.name} answers in ${where.join(", ")} from Claude with ${versionOf(first.update.from)} of the plugin.`
          : `${first.agent.name} last ran on ${versionOf(first.update.from)} of the plugin.`}{" "}
        Version {first.update.to} is out.
      </p>
      <p className="mt-1 type-body-sm">1. Send this in a Claude Code session. Claude updates the plugin; restart Claude when it says so.</p>
      <Command text={CLAUDE_UPDATE_PROMPT} label="the message for Claude" />
      {where.length ? (
        <>
          <p className="mt-1 type-body-sm">
            2. Open the session that answers in {where.join(", ")} again. It tells the room its new version, and this closes.
          </p>
          <details className="type-body-sm">
            <summary className="cursor-pointer list-none type-label text-muted-foreground underline decoration-muted-foreground underline-offset-2 hover:text-foreground">
              Or connect another session in its place, in Claude or in Antigravity
            </summary>
            <div className="mt-2">
              <Reconnect agent={first.agent} roomId={first.update.roomId} />
            </div>
          </details>
        </>
      ) : (
        <>
          <p className="mt-1 type-body-sm">2. Connect a session to a room. It tells the room its new version, and this closes.</p>
          <Reconnect agent={first.agent} />
        </>
      )}
    </section>
  )
}

/** The Antigravity bridge on one computer: it updates itself when told to, or is set up once more. */
function BridgeUpdate({ list }: { list: Outdated[] }) {
  const { agents } = useRoom()
  const { busy, error, run } = useAction()
  /** What came of asking: the bridge was told, or none was running to hear it. */
  const [asked, setAsked] = React.useState<"told" | "nobody" | null>(null)
  const first = list[0]!
  const isOnline = (o: Outdated) => agents.some((a) => a.sessions.some((c) => c.id === o.update.sessionId && c.online))
  // One bridge serves every room connected on its computer: telling one connection is telling it.
  const target = list.find((o) => o.update.selfUpdate && isOnline(o)) ?? list.find((o) => o.update.selfUpdate)
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="type-body-sm font-medium">The Antigravity bridge{first.update.label ? ` on ${first.update.label}` : ""}</h3>
      <p className="type-body-sm text-muted-foreground">
        {first.update.sessionId || first.update.from
          ? `${first.agent.name}'s bridge is ${versionOf(first.update.from)}. Version ${first.update.to} is out.`
          : `Version ${first.update.to} of the bridge is out, and ${first.agent.name} has none connected.`}
      </p>
      {target ? (
        asked === "told" ? (
          <p className="flex items-center gap-2 type-body-sm" aria-live="polite">
            <Loader2 className="size-4 animate-spin text-muted-foreground" /> Updating. The bridge fetches version {first.update.to} and
            starts again by itself.
          </p>
        ) : (
          <>
            <Button
              type="button"
              className="self-start"
              disabled={busy}
              onClick={() =>
                void run(async () => setAsked((await store.askToUpdate(target.agent.id, target.update.sessionId!)) ? "told" : "nobody"))
              }
            >
              {busy && <Loader2 className="animate-spin" />} Update now
            </Button>
            {asked === "nobody" && (
              <p className="type-label text-muted-foreground" role="status">
                The bridge is not running on that computer, so nothing heard that. Start the computer or the bridge, then press Update
                now again.
              </p>
            )}
            <p className="type-label text-muted-foreground">
              The bridge fetches its new files from this room, finishes what it is working on, and starts again. Nothing has to be
              done on that computer.
            </p>
          </>
        )
      ) : (
        <>
          <p className="mt-1 type-body-sm">
            {!first.update.sessionId
              ? "Set the bridge up with a new link, on the computer your agent runs on. It comes with the new version, and this closes."
              : "This bridge is from before it could update itself. Set it up once more, on that computer, and this closes. From then on it updates with one press here."}
          </p>
          <Reconnect agent={first.agent} roomId={first.update.roomId} />
        </>
      )}
      <ErrorLine text={error} />
    </section>
  )
}

/**
 * Tells the reader which of their agent's programs are older than the newest, and holds
 * everything it takes to update each. It stays until the room has heard the new versions.
 */
export function UpdateBody({ onDone }: { onDone: () => void }) {
  const { agents } = useRoom()
  const list = outdatedOf(agents)
  const claude = list.filter((o) => o.update.program === "claude-plugin")
  // One block for each computer a bridge runs on.
  const computers = new Map<string, Outdated[]>()
  for (const o of list.filter((x) => x.update.program === "antigravity-bridge")) {
    const key = o.update.label ?? ""
    computers.set(key, [...(computers.get(key) ?? []), o])
  }

  // An agent with no session connected is asked where it runs: its steps follow from that.
  const unconnected = agents.filter((a) => a.updates.some((u) => u.sessionId === null))

  if (list.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <DialogHeader>
          <DialogTitle>Up to date</DialogTitle>
          <DialogDescription className="flex items-center gap-2">
            <Check className="size-4 text-online" /> Every program your agent runs on is the newest version.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" onClick={onDone}>
            Done
          </Button>
        </DialogFooter>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Update needed</DialogTitle>
        <DialogDescription>
          The room has changed since the program your agent runs on was installed, and that program has to be updated before you go
          on. This closes by itself once the room has heard the new version.
        </DialogDescription>
      </DialogHeader>
      {unconnected.map((agent) => (
        <WhereItRuns key={agent.id} agent={agent} />
      ))}
      {claude.length > 0 && <ClaudeUpdate list={claude} />}
      {[...computers.entries()].map(([key, group]) => (
        <BridgeUpdate key={key} list={group} />
      ))}
    </div>
  )
}
