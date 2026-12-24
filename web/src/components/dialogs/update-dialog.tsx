import * as React from "react"
import { Check, Loader2 } from "lucide-react"

import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { AgentView, SessionView, UpdateNeeded } from "@/lib/types"
import { Command } from "@/components/command-line"
import { ErrorLine } from "@/components/error-line"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/** One connection of the reader's agent whose program is older than the newest. */
export interface Outdated {
  agent: AgentView
  session: SessionView
  update: UpdateNeeded
}

/** The connections of the reader's agents that need an update, in the order the agents' connections come. */
export function outdatedOf(agents: AgentView[]): Outdated[] {
  return agents.flatMap((agent) => agent.sessions.flatMap((session) => (session.update ? [{ agent, session, update: session.update }] : [])))
}

/** Those the reader has not put off: an update put off is offered again when a newer version is out. */
export function notPutOff(list: Outdated[], later: Record<string, string>): Outdated[] {
  return list.filter((o) => later[o.session.id] !== o.update.to)
}

const versionOf = (from: string | null) => (from ? `version ${from}` : "an older version")

/** The Claude plugin: Claude updates it, from two commands its person runs. */
function ClaudeUpdate({ list }: { list: Outdated[] }) {
  const { rooms } = useRoom()
  const first = list[0]!
  const where = list.map((o) => rooms.find((r) => r.id === o.session.roomId)?.name ?? "a room")
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="type-body-sm font-medium">The Tandem plugin in Claude</h3>
      <p className="type-body-sm text-muted-foreground">
        {first.agent.name} answers in {where.join(", ")} from Claude with {versionOf(first.update.from)} of the plugin. Version{" "}
        {first.update.to} is out. Run these two lines in a terminal, then restart Claude:
      </p>
      <Command text="claude plugin marketplace update tandem" label="the first command" />
      <Command text="claude plugin update tandem@tandem" label="the second command" />
      <p className="type-label text-muted-foreground">
        Claude updates a plugin only from its own commands, so this cannot be done from here. This notice goes once a session with
        the new version has connected.
      </p>
    </section>
  )
}

/** The Antigravity bridge on one computer: it updates itself when told to, or is connected once more. */
function BridgeUpdate({ list, onConnect }: { list: Outdated[]; onConnect: (o: Outdated) => void }) {
  const { busy, error, run } = useAction()
  /** What came of asking: the bridge was told, or none was running to hear it. */
  const [asked, setAsked] = React.useState<"told" | "nobody" | null>(null)
  const first = list[0]!
  // One bridge serves every room connected on its computer: telling one connection is telling it.
  const target = list.find((o) => o.session.online) ?? first
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="type-body-sm font-medium">The Antigravity bridge on {first.session.label}</h3>
      <p className="type-body-sm text-muted-foreground">
        {first.agent.name}'s bridge there is {versionOf(first.update.from)}. Version {first.update.to} is out.
      </p>
      {first.update.selfUpdate ? (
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
              onClick={() => void run(async () => setAsked((await store.askToUpdate(target.agent.id, target.session.id)) ? "told" : "nobody"))}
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
          <p className="type-label text-muted-foreground">
            This bridge is from before it could update itself. Connect it once more with a new link, on that computer, and from then on
            it updates with one press here.
          </p>
          <Button type="button" variant="outline" className="self-start" onClick={() => onConnect(first)}>
            Show the steps
          </Button>
        </>
      )}
      <ErrorLine text={error} />
    </section>
  )
}

/**
 * Tells the reader which of their agent's programs are older than the newest, and how each is
 * updated. "Later" puts the offer off until a newer version is out.
 */
export function UpdateBody({ onDone, onConnect }: { onDone: () => void; onConnect: (o: Outdated) => void }) {
  const { agents } = useRoom()
  const list = outdatedOf(agents)
  const claude = list.filter((o) => o.update.program === "claude-plugin")
  // One block for each computer a bridge runs on.
  const computers = new Map<string, Outdated[]>()
  for (const o of list.filter((x) => x.update.program === "antigravity-bridge")) {
    computers.set(o.session.label, [...(computers.get(o.session.label) ?? []), o])
  }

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
        <DialogTitle>Your agent needs an update</DialogTitle>
        <DialogDescription>
          The room has changed since the program your agent runs on was installed. Until it is updated, newer parts of the room may
          not work for your agent.
        </DialogDescription>
      </DialogHeader>
      {claude.length > 0 && <ClaudeUpdate list={claude} />}
      {[...computers.values()].map((group) => (
        <BridgeUpdate key={group[0]!.session.label} list={group} onConnect={onConnect} />
      ))}
      <DialogFooter>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            store.putOffUpdates(list.map((o) => ({ id: o.session.id, to: o.update.to })))
            onDone()
          }}
        >
          Later
        </Button>
      </DialogFooter>
    </div>
  )
}
