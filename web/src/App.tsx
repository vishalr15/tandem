import * as React from "react"

import { addressOf } from "@/lib/address"
import { store, useRoom } from "@/lib/store"
import { CenteredPanel } from "@/components/centered-panel"
import { JoinScreen } from "@/screens/join-screen"
import { PairScreen } from "@/screens/pair-screen"
import { RoomScreen } from "@/screens/room-screen"
import { SignedOutScreen } from "@/screens/signed-out-screen"

type Route =
  { name: "join"; token: string } | { name: "pair" } | { name: "room" }

function routeOf(): Route {
  if (location.pathname === "/join" && location.hash.length > 1) {
    return { name: "join", token: decodeURIComponent(location.hash.slice(1)) }
  }
  if (location.pathname === "/pair") return { name: "pair" }
  return { name: "room" }
}

export function App() {
  const [route, setRoute] = React.useState<Route>(routeOf)
  const state = useRoom()

  React.useEffect(() => {
    if (route.name === "room") void store.boot()
    else void store.loadProviders()
  }, [route.name])

  if (route.name === "join") {
    return (
      <JoinScreen
        token={route.token}
        onJoined={(roomId) => {
          history.replaceState(null, "", addressOf({ kind: "room", roomId }))
          setRoute({ name: "room" })
        }}
      />
    )
  }
  if (route.name === "pair") return <PairScreen />

  if (state.phase === "loading") {
    return (
      <CenteredPanel>
        <p className="type-body-sm text-muted-foreground">Loading…</p>
      </CenteredPanel>
    )
  }
  if (state.phase === "failed") {
    return (
      <CenteredPanel title="Something went wrong">
        <p className="type-body-sm text-muted-foreground">{state.failure}</p>
      </CenteredPanel>
    )
  }
  if (state.phase === "signedOut") return <SignedOutScreen />
  return <RoomScreen />
}

export default App
