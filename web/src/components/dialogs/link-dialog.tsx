import * as React from "react"

import { messageOf } from "@/lib/api"
import { CopyField } from "@/components/copy-field"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

interface LinkProps {
  title: string
  explanation: string
  request: () => Promise<{ url: string }>
}

/** Mounted while the dialog is open: it asks for the link once and shows it. */
function LinkBody({ title, explanation, request }: LinkProps) {
  const [url, setUrl] = React.useState("")
  const [error, setError] = React.useState("")
  const ask = React.useRef(request)

  React.useEffect(() => {
    let cancelled = false
    ask.current().then(
      (data) => !cancelled && setUrl(data.url),
      (err) => !cancelled && setError(messageOf(err))
    )
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {url ? explanation : error ? "" : "Making the link…"}
        </DialogDescription>
      </DialogHeader>
      {url && <CopyField text={url} label="Copy link" />}
      {error && (
        <p role="alert" className="type-body-sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}

/** Asks the server for a single-use link and shows it for copying. */
export function LinkDialog({
  open,
  onOpenChange,
  ...link
}: LinkProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <LinkBody {...link} />
      </DialogContent>
    </Dialog>
  )
}
