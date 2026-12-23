import * as React from "react"

import { api, messageOf } from "@/lib/api"
import { NAME_HINT } from "@/lib/format"
import { useRoom } from "@/lib/store"
import type { InvitePeek, MeResponse, UserView } from "@/lib/types"
import { CenteredPanel } from "@/components/centered-panel"
import { ProviderButtons } from "@/components/provider-buttons"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

/**
 * The screen an invite, first-run or device link opens.
 *
 * A room invite adds whoever opens it to that room: someone signed in joins as
 * themselves, and someone signed out signs in with a provider first when one is
 * switched on, or else picks a name. Afterwards the page opens on that room.
 */
export function JoinScreen({
  token,
  onJoined,
}: {
  token: string
  onJoined: (roomId: string | null) => void
}) {
  const { providers } = useRoom()
  const [invite, setInvite] = React.useState<InvitePeek | null>(null)
  const [me, setMe] = React.useState<UserView | null>(null)
  const [broken, setBroken] = React.useState("")
  const [name, setName] = React.useState("")
  const [roomName, setRoomName] = React.useState("Room")
  const [error, setError] = React.useState("")
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const peek = await api<InvitePeek>("POST", "/api/invites/peek", {
          token,
        })
        // Someone who is signed in already joins another room as themselves.
        const current =
          peek.kind === "person"
            ? await api<MeResponse>("GET", "/api/me").then(
                (d) => d.me,
                () => null
              )
            : null
        if (cancelled) return
        setMe(current)
        setInvite(peek)
      } catch (err) {
        if (!cancelled) setBroken(messageOf(err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token])

  if (broken) {
    return (
      <CenteredPanel title="This link does not work">
        <p className="type-body-sm text-muted-foreground">{broken}</p>
      </CenteredPanel>
    )
  }
  if (!invite) {
    return (
      <CenteredPanel>
        <p className="type-body-sm text-muted-foreground">Checking the link…</p>
      </CenteredPanel>
    )
  }

  const asMyself = invite.kind === "person" && me !== null

  if (invite.kind === "person" && !asMyself && providers.length > 0) {
    return (
      <CenteredPanel title={`Join "${invite.roomName}"`}>
        <p className="type-body-sm text-muted-foreground">
          Sign in to join this room. Next time, the same account signs you
          straight in.
        </p>
        <ProviderButtons
          providers={providers}
          label="Continue with"
          body={() => ({ invite: token })}
          onError={setError}
          primary
        />
        {error && (
          <p role="alert" className="type-body-sm text-destructive">
            {error}
          </p>
        )}
      </CenteredPanel>
    )
  }

  const needsName = invite.kind !== "device" && !asMyself
  const title =
    invite.kind === "device"
      ? "Sign in on this device"
      : invite.kind === "setup"
        ? "Set up this room server"
        : `Join "${invite.roomName}"`
  const submitLabel =
    invite.kind === "device"
      ? `Sign in as ${invite.userName}`
      : asMyself
        ? `Join as ${me.name}`
        : "Join"

  async function join(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError("")
    try {
      const joined = await api<{ roomId?: string | null }>("POST", "/api/join", {
        token,
        name: name.trim(),
        roomName: roomName.trim(),
      })
      onJoined(joined.roomId ?? null)
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <CenteredPanel title={title}>
      <form className="flex flex-col gap-4" onSubmit={join}>
        {needsName && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="join-name">Your name</Label>
            <Input
              id="join-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="nickname"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={30}
              autoFocus
            />
            <p className="type-label text-muted-foreground">{NAME_HINT}</p>
          </div>
        )}
        {invite.kind === "setup" && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="join-room">Name of the first room</Label>
            <Input
              id="join-room"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              maxLength={60}
            />
          </div>
        )}
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
        {needsName && providers.length > 0 && (
          <>
            <p className="type-body-sm text-muted-foreground">
              Or join with an account, so you can sign in again later without a
              link. Leave the name empty to use the one on that account.
            </p>
            <ProviderButtons
              providers={providers}
              label="Join with"
              body={() => ({
                invite: token,
                name: name.trim(),
                roomName: roomName.trim(),
              })}
              onError={setError}
            />
          </>
        )}
        {error && (
          <p role="alert" className="type-body-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </CenteredPanel>
  )
}
