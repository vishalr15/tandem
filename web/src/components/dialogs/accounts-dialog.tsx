import * as React from "react"

import { api, messageOf } from "@/lib/api"
import { PROVIDER_NAMES } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { ProviderButtons } from "@/components/provider-buttons"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

/** Mounted while the dialog is open. */
function AccountsBody() {
  const { me, providers, identities } = useRoom()
  const [error, setError] = React.useState("")
  const linked = new Map(identities.map((i) => [i.provider, i.label]))
  const unlinked = providers.filter((p) => !linked.has(p))

  async function remove(provider: string) {
    try {
      await api("POST", `/api/identities/${provider}/unlink`, {})
      await store.refreshMe()
    } catch (err) {
      setError(messageOf(err))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Sign-in accounts</DialogTitle>
        <DialogDescription>
          An account linked here signs you in as {me?.name} on any device,
          without a link. It gives nobody else a way in.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        {providers
          .filter((p) => linked.has(p))
          .map((p) => (
            <div
              key={p}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
            >
              <span className="min-w-0 type-body-sm">
                <span className="font-medium">{PROVIDER_NAMES[p] ?? p}</span>
                <span className="block truncate type-label text-muted-foreground">
                  {linked.get(p)}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                onClick={() => void remove(p)}
              >
                Remove
              </Button>
            </div>
          ))}
        <ProviderButtons
          providers={unlinked}
          label="Link"
          body={() => ({ link: true })}
          onError={setError}
        />
      </div>
      {error && (
        <p role="alert" className="type-body-sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}

/** The Google and GitHub accounts that sign the person in, with a way to add or remove one. */
export function AccountsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <AccountsBody />
      </DialogContent>
    </Dialog>
  )
}
