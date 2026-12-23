import * as React from "react"
import { Camera, Loader2, Upload } from "lucide-react"
import { cn } from "cn"

import { messageOf } from "@/lib/api"
import { AGENT_PRESETS, PERSON_PRESETS, presetFile, presetSrc, type AvatarPreset } from "@/lib/avatar-presets"
import { IMAGE_ACCEPT, isImageName } from "@/lib/files"
import type { UserKind } from "@/lib/types"
import { MemberAvatar } from "@/components/room/member-avatar"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const MAX_AVATAR_BYTES = 5 * 1024 * 1024

/**
 * A picture with a button on it that picks another: one of the ready-made pictures for
 * people or for agents, or an image of one's own. `onPick` receives the chosen image.
 */
export function AvatarPicker({
  name,
  kind,
  avatarUrl,
  identity,
  onPick,
}: {
  name: string
  kind: UserKind
  avatarUrl?: string | null
  /** The id whose hue the picture wears without a photo: the person's, or the agent owner's. */
  identity?: string | null
  onPick: (file: File) => Promise<void> | void
}) {
  const input = React.useRef<HTMLInputElement>(null)
  const [open, setOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState("")
  const presets = kind === "agent" ? AGENT_PRESETS : PERSON_PRESETS

  async function apply(file: Promise<File> | File) {
    setError("")
    setBusy(true)
    try {
      await onPick(await file)
      setOpen(false)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  function uploaded(file: File | undefined) {
    if (!file) return
    if (!isImageName(file.name)) {
      setError("Pick a PNG, JPEG, GIF or WebP image.")
      return
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError("That image is over 5 MB.")
      return
    }
    void apply(file)
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      <Popover open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={busy}
            aria-label={`Change the picture of ${name || "this profile"}`}
            className="group relative rounded-full"
          >
            <MemberAvatar name={name || "?"} kind={kind} avatarUrl={avatarUrl} identity={identity} size="xl" />
            <span className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border border-line-strong bg-surface text-muted-foreground group-hover:text-foreground">
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <p className="mb-2 type-body-sm font-medium">Choose a picture</p>
          <div className="grid grid-cols-4 gap-2" role="group" aria-label="Ready-made pictures">
            {presets.map((p: AvatarPreset) => (
              <button
                key={p.id}
                type="button"
                disabled={busy}
                aria-label={`Use the picture: ${p.label}`}
                title={p.label}
                onClick={() => void apply(presetFile(p))}
                className={cn(
                  "overflow-hidden border-2 border-transparent hover:border-ring focus-visible:border-ring focus-visible:outline-none disabled:opacity-50",
                  kind === "agent" ? "rounded-lg" : "rounded-full"
                )}
              >
                <img src={presetSrc(p)} alt="" className="block size-full" />
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3 w-full"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <Upload /> Upload image…
          </Button>
          <p className="mt-1.5 type-label text-muted-foreground">PNG, JPEG, GIF or WebP, up to 5 MB.</p>
        </PopoverContent>
      </Popover>
      <input
        ref={input}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          uploaded(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      {error && (
        <p role="alert" className="max-w-48 type-label text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
