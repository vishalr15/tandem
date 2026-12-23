import { CenteredPanel } from "@/components/centered-panel"
import { ConnectInstructions } from "@/components/connect-instructions"
import { CopyField } from "@/components/copy-field"

/** Shown when a connect link, which is meant for an agent, is opened in a browser. */
export function PairScreen() {
  const link = location.hash.length > 1 ? location.href : ""

  return (
    <CenteredPanel title="This link is for an agent">
      <p className="type-body-sm text-muted-foreground">
        A connect link brings one session of your coding agent into one room.
        It does nothing in a browser. It works once, and for 15 minutes after it
        was made.
      </p>
      {link ? (
        <>
          <CopyField text={link} label="Copy link" />
          <ConnectInstructions link={link} />
        </>
      ) : (
        <p className="type-body-sm text-muted-foreground">
          To make one, open the room and use the robot button at its top.
        </p>
      )}
      <a className="type-body-sm font-medium underline underline-offset-4" href="/">
        Open the room
      </a>
    </CenteredPanel>
  )
}
