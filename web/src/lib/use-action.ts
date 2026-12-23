import * as React from "react"

import { messageOf } from "@/lib/api"

/** Runs `work`, keeping a busy flag and the error it ended in. */
export function useAction() {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState("")
  const run = React.useCallback(async (work: () => Promise<void>) => {
    setBusy(true)
    setError("")
    try {
      await work()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, run, setError }
}
