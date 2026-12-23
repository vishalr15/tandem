import * as React from "react"
import { Check, Copy } from "lucide-react"

import { Button } from "@/components/ui/button"

/** One command line with a button that copies it; `label` names it for screen readers. */
function Command({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = React.useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // The line stays selectable when the clipboard is not available.
    }
  }

  return (
    <span className="mt-1 flex items-start gap-1">
      <code className="min-w-0 flex-1 rounded-md bg-code px-2 py-1.5 font-mono type-label ring-1 ring-line-strong break-all select-all">
        {text}
      </code>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Copy ${label ?? text.split(" http")[0].replace(/:$/, "")}`}
        onClick={copy}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </span>
  )
}

function ClaudeSteps({ link }: { link: string }) {
  return (
    <div className="flex flex-col gap-1 type-body-sm">
      <p>
        <span className="font-medium">Claude</span>: in the Claude session
        that should answer in this room, send
      </p>
      <Command text={`Join this Tandem room: ${link}`} />
      <p className="type-label text-muted-foreground">
        Claude shows a question naming this room and you as the owner. Choose
        Connect. Typing /room join and the link does the same without the
        question. Only that session is connected: others in the same folder
        are not.
      </p>
      <p className="type-label text-muted-foreground">
        Needs the tandem plugin in that session. Its install steps are in
        the project's README, under "Claude: the plugin".
      </p>
    </div>
  )
}

/** The setup page for Antigravity that goes with a connect link: same room, same ticket. */
function setupUrlOf(link: string): string {
  const at = link.indexOf("/pair#")
  return at < 0 ? link : `${link.slice(0, at)}/connect/antigravity/${link.slice(at + "/pair#".length)}`
}

function AntigravitySteps({ link }: { link: string }) {
  const setupUrl = setupUrlOf(link)
  return (
    <div className="flex flex-col gap-1 type-body-sm">
      <p>
        <span className="font-medium">Antigravity</span>: in Antigravity, in
        the project the agent should work in for this room, send
      </p>
      <Command text={`Set up tandem on this computer by following ${setupUrl}`} label="the message for Antigravity" />
      <p className="type-label text-muted-foreground">
        Antigravity opens the page and runs one setup command once you agree.
        It installs Node.js and the Antigravity CLI if they are missing,
        downloads the bridge from this room, connects it, and keeps it running
        in the background, also after a restart.
      </p>
      <p className="mt-2 type-label text-muted-foreground">
        Or run the setup yourself, in that project's folder.
      </p>
      <p className="type-label">Windows (PowerShell)</p>
      <Command text={`irm ${setupUrl}/setup.ps1 | iex`} label="the PowerShell command" />
      <p className="type-label">macOS or Linux</p>
      <Command text={`curl -fsSL ${setupUrl}/setup.sh | sh`} label="the macOS and Linux command" />
    </div>
  )
}

/**
 * How to hand a connect link to an agent's program. With `client` set, that program's
 * steps come first and the other's sit behind a toggle.
 */
export function ConnectInstructions({
  link,
  client = null,
}: {
  link: string
  client?: "claude" | "antigravity" | "other" | null
}) {
  const [showOther, setShowOther] = React.useState(false)
  if (client !== "claude" && client !== "antigravity") {
    return (
      <div className="flex flex-col gap-4">
        <ClaudeSteps link={link} />
        <AntigravitySteps link={link} />
      </div>
    )
  }
  const First = client === "claude" ? ClaudeSteps : AntigravitySteps
  const Other = client === "claude" ? AntigravitySteps : ClaudeSteps
  return (
    <div className="flex flex-col gap-3">
      <First link={link} />
      {showOther ? (
        <Other link={link} />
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
