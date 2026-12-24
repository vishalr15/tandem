import * as React from "react"

import { useRoom } from "@/lib/store"
import { Command } from "@/components/command-line"
import { PluginSteps } from "@/components/plugin-steps"

/** What a connect line is for and how long it lasts, as the steps of either program need it. */
interface StepsProps {
  link: string
  /** The room's name, when the page knows it. */
  room?: string
  /** Minutes the link still works for, when the page knows it. */
  minutes?: number
}

function expiryOf(minutes?: number): string {
  return minutes ? `It works once, for the next ${minutes} minutes. ` : ""
}

function ClaudeSteps({ link, room, minutes }: StepsProps) {
  const newest = useRoom().latest["claude-plugin"]
  return (
    <div className="flex flex-col gap-1 type-body-sm">
      <p>
        <span className="font-medium">Claude</span>: in the Claude session
        that should answer in {room ?? "this room"}, send
      </p>
      <Command text={`Join this Tandem room: ${link}`} />
      <p className="type-label text-muted-foreground">
        {expiryOf(minutes)}Claude asks before it connects: choose Connect.
        Only that session answers in the room.
      </p>
      <details className="group type-label text-muted-foreground">
        <summary className="cursor-pointer list-none underline decoration-muted-foreground underline-offset-2 hover:text-foreground">
          Needs the Tandem plugin in that session{newest ? `, version ${newest} or newer` : ""}. How to install or update it
        </summary>
        <div className="mt-2 rounded-xl bg-control p-3 ring-1 ring-line-strong">
          <PluginSteps />
        </div>
      </details>
    </div>
  )
}

/** The setup page for Antigravity that goes with a connect link: same room, same ticket. */
function setupUrlOf(link: string): string {
  const at = link.indexOf("/pair#")
  return at < 0 ? link : `${link.slice(0, at)}/connect/antigravity/${link.slice(at + "/pair#".length)}`
}

function AntigravitySteps({ link, room, minutes }: StepsProps) {
  const setupUrl = setupUrlOf(link)
  return (
    <div className="flex flex-col gap-1 type-body-sm">
      <p>
        <span className="font-medium">Antigravity</span>: in Antigravity, in
        the project the agent should work in for {room ?? "this room"}, send
      </p>
      <Command text={`Set up Tandem on this computer by following ${setupUrl}`} label="the message for Antigravity" />
      <p className="type-label text-muted-foreground">
        {expiryOf(minutes)}Antigravity opens the page and runs one setup command once you agree.
        It installs Node.js and the Antigravity CLI if they are missing,
        downloads the bridge from this room, connects it, and keeps it running
        in the background, also after a restart.
      </p>
      <details className="type-label text-muted-foreground">
        <summary className="cursor-pointer list-none underline decoration-muted-foreground underline-offset-2 hover:text-foreground">
          Or run the setup yourself, in a terminal
        </summary>
        <div className="mt-2 flex flex-col gap-1 text-foreground">
          <p className="text-muted-foreground">Run one of these in that project's folder.</p>
          <p>Windows (PowerShell)</p>
          <Command text={`irm ${setupUrl}/setup.ps1 | iex`} label="the PowerShell command" />
          <p>macOS or Linux</p>
          <Command text={`curl -fsSL ${setupUrl}/setup.sh | sh`} label="the macOS and Linux command" />
        </div>
      </details>
    </div>
  )
}

/**
 * How to hand a connect link to an agent's program: the line to send, never the link alone.
 * With `client` set, that program's steps come first and the other's sit behind a toggle.
 */
export function ConnectInstructions({
  client = null,
  ...steps
}: StepsProps & {
  client?: "claude" | "antigravity" | "other" | null
}) {
  const [showOther, setShowOther] = React.useState(false)
  if (client !== "claude" && client !== "antigravity") {
    return (
      <div className="flex flex-col gap-4">
        <ClaudeSteps {...steps} />
        <AntigravitySteps {...steps} />
      </div>
    )
  }
  const First = client === "claude" ? ClaudeSteps : AntigravitySteps
  const Other = client === "claude" ? AntigravitySteps : ClaudeSteps
  return (
    <div className="flex flex-col gap-3">
      <First {...steps} />
      {showOther ? (
        <Other {...steps} />
      ) : (
        <button
          type="button"
          className="self-start type-label text-muted-foreground underline underline-offset-2 hover:text-foreground"
          onClick={() => setShowOther(true)}
        >
          {client === "claude" ? "Using Antigravity instead?" : "Using Claude instead?"}
        </button>
      )}
    </div>
  )
}
