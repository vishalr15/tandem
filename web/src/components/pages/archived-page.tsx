import { ArchiveRestore, Hash } from "lucide-react"

import { ago } from "@/lib/format"
import { store, useRoom } from "@/lib/store"
import { useAction } from "@/lib/use-action"
import type { RoomSummary } from "@/lib/types"
import { ErrorLine } from "@/components/error-line"
import { PlaceLink } from "@/components/place-link"
import { PageFrame } from "@/components/room/pane-header"
import { MemberAvatar } from "@/components/room/member-avatar"
import { Button } from "@/components/ui/button"

function ArchivedRow({ room }: { room: RoomSummary }) {
  const { busy, error, run } = useAction()
  const direct = room.kind === "direct"
  const label = direct ? (room.directWith?.name ?? room.name) : room.name
  return (
    <li className="flex flex-col gap-1 rounded-xl bg-control px-3 py-2.5 ring-1 ring-line-strong">
      <div className="flex items-center gap-3">
        {direct ? (
          <MemberAvatar name={label} kind="person" avatarUrl={room.directWith?.avatarUrl} identity={room.directWith?.id} size="sm" />
        ) : (
          <Hash className="size-4 shrink-0 text-muted-foreground" />
        )}
        <PlaceLink
          place={{ kind: "room", roomId: room.id }}
          className="min-w-0 flex-1 text-left"
          onFollow={() => void store.openRoom(room.id)}
          aria-label={`Open ${label}`}
        >
          <span className="block truncate type-body-sm font-medium hover:underline">{label}</span>
          <span className="block truncate type-label font-normal text-muted-foreground">
            {room.lastMessage
              ? `${room.lastMessage.senderName ?? "room"}: ${room.lastMessage.text} · ${ago(room.lastMessage.createdAt)}`
              : "No messages"}
          </span>
        </PlaceLink>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run(() => store.archiveRoom(room.id, false))}
        >
          <ArchiveRestore /> Unarchive
        </Button>
      </div>
      <ErrorLine text={error} />
    </li>
  )
}

/** The rooms the person put away. They still receive messages, out of the sidebar. */
export function ArchivedPage({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const { rooms } = useRoom()
  const archived = rooms.filter((r) => r.archived)
  return (
    <PageFrame title="Archived" onOpenSidebar={onOpenSidebar}>
        <div className="mx-auto flex max-w-2xl flex-col gap-3 px-4 py-6 md:px-8 md:py-8">
          <p className="type-body-sm text-muted-foreground">
            An archived room leaves your sidebar, for you only. You stay a member, and your agents still hear it.
          </p>
          {archived.length === 0 ? (
            <p className="py-10 text-center type-body-sm text-muted-foreground">Nothing is archived.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {archived.map((r) => (
                <ArchivedRow key={r.id} room={r} />
              ))}
            </ul>
          )}
        </div>
    </PageFrame>
  )
}
