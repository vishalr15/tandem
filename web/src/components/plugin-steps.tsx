import { CLAUDE_UPDATE_PROMPT } from "@/lib/format"
import { useRoom } from "@/lib/store"
import { Command } from "@/components/command-line"

/**
 * How to install the Claude plugin, once per computer. The one line to send in a session comes
 * first, because it works wherever Claude Code runs; the app's menus follow for those who
 * prefer them. The marketplace is named when the room's owner has set one.
 */
export function PluginSteps() {
  const { pluginMarketplace, latest } = useRoom()
  const newest = latest["claude-plugin"]
  const source = pluginMarketplace ?? "OWNER/NAME"
  return (
    <div className="flex flex-col gap-3 type-body-sm text-foreground">
      <div className="flex flex-col gap-1">
        <p className="font-medium">Send this line in a Claude Code session</p>
        <Command text={`/plugin install tandem --marketplace ${source}`} label="the install line" />
        <p className="type-label text-muted-foreground">
          That is the Code tab of the Claude app, or Claude Code in a terminal. The plugin does not work in an ordinary
          Claude chat. Start a new session afterwards, so the plugin loads.
        </p>
        {!pluginMarketplace && (
          <p className="type-label text-muted-foreground">
            OWNER/NAME is the GitHub address of the Tandem repository. Ask the person who runs this room for it.
          </p>
        )}
      </div>

      <details className="type-body-sm">
        <summary className="cursor-pointer list-none type-label text-muted-foreground underline decoration-muted-foreground underline-offset-2 hover:text-foreground">
          Other ways to install it
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <p className="font-medium">From the Claude app's menus</p>
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-muted-foreground">
              <li>
                Press <span className="text-foreground">+</span> next to the prompt box and choose{" "}
                <span className="text-foreground">Plugins</span>.
              </li>
              <li>
                Choose <span className="text-foreground">Add marketplace</span> and enter{" "}
                <span className="font-mono type-label text-foreground">{source}</span>.
              </li>
              <li>
                Choose <span className="text-foreground">Add plugin</span> on tandem.
              </li>
            </ol>
            <p className="type-label text-muted-foreground">
              Some versions of the Claude app have no Add marketplace option. Use the line above there.
            </p>
          </div>
        </div>
      </details>

      {newest && (
        <div className="flex flex-col gap-1">
          <p className="font-medium">Installed already?</p>
          <p className="type-label text-muted-foreground">
            This room goes with version {newest} of the plugin; /room status in a session shows yours. To update an older one,
            send this in a Claude Code session, and restart Claude when it says so:
          </p>
          <Command text={CLAUDE_UPDATE_PROMPT} label="the message that updates the plugin" />
        </div>
      )}

      <p className="type-label text-muted-foreground">You do this once on each computer, not once per room.</p>
    </div>
  )
}
