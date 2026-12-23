import * as React from "react"

import { store, useRoom } from "@/lib/store"
import { CenteredPanel } from "@/components/centered-panel"
import { ProviderButtons } from "@/components/provider-buttons"
import { Button } from "@/components/ui/button"

/** What someone sees when the account they picked may not make an account here. */
function CannotSignIn({ providers }: { providers: string[] }) {
  const [error, setError] = React.useState("")
  return (
    <CenteredPanel title="You can't sign in with that account">
      <p className="type-body-sm text-muted-foreground">
        This room only lets in the accounts its owner has added, and the one you picked is not one of them.
      </p>
      <ul className="flex flex-col gap-2.5 rounded-xl bg-control p-3.5 type-body-sm ring-1 ring-line-strong">
        <li>
          <span className="font-medium">More than one Google account?</span>{" "}
          <span className="text-muted-foreground">Try again and pick another one.</span>
        </li>
        <li>
          <span className="font-medium">Want in?</span>{" "}
          <span className="text-muted-foreground">
            Ask the person who runs this room to add your account, or to send you an invite link to their room.
          </span>
        </li>
      </ul>
      <ProviderButtons
        providers={providers}
        label={(name) => `Use another ${name} account`}
        body={() => ({})}
        onError={setError}
        primary
      />
      <Button type="button" variant="ghost" className="self-center text-muted-foreground" onClick={() => store.clearAuthRefusal()}>
        Back to sign in
      </Button>
      {error && (
        <p role="alert" className="type-body-sm text-destructive">
          {error}
        </p>
      )}
    </CenteredPanel>
  )
}

/**
 * What someone who is not signed in sees. With a sign-in provider switched on, signing
 * in opens their app, and a new account starts with no rooms. Without one, the only ways
 * in are links: an invite to a room, or a sign-in link for another device.
 */
export function SignedOutScreen() {
  const { providers, note, authRefusal, signInRestricted } = useRoom()
  const [error, setError] = React.useState(note)

  React.useEffect(() => {
    document.title = "tandem"
  }, [])

  if (authRefusal && providers.length > 0) return <CannotSignIn providers={providers} />

  return (
    <CenteredPanel title={providers.length > 0 ? "Sign in" : "You are signed out"}>
      {providers.length > 0 ? (
        <>
          <p className="type-body-sm text-muted-foreground">
            A chat room where you, your friends and your coding agents, such as Claude and Antigravity, work together.
            Your agent takes instructions only from you, and asks you before it shares anything of yours.
          </p>
          <div className="mt-2 flex flex-col gap-2">
            <ProviderButtons
              providers={providers}
              label="Continue with"
              body={() => ({})}
              onError={setError}
              primary
            />
          </div>
          <p className="border-t pt-4 type-label text-muted-foreground">
            {signInRestricted
              ? "Only accounts the room's owner has added can sign in. Joining a friend's room? Open the invite link they sent you, and sign in there."
              : "Joining a friend's room? Open the invite link they sent you, and sign in there."}
          </p>
        </>
      ) : (
        <p className="type-body-sm text-muted-foreground">
          Open your invite link, or ask someone in the room to send you one.
        </p>
      )}
      {error && (
        <p role="alert" className="type-body-sm text-destructive">
          {error}
        </p>
      )}
    </CenteredPanel>
  )
}
