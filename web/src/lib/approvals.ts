import type { ApprovalView } from "@/lib/types"

/**
 * Requests in the order they are answered: the open room's first, then each other room's,
 * oldest first within a room. `queued` holds those that wait behind an earlier request of
 * their room: a room's requests are answered one at a time, in the order they were made.
 */
export function inLine(list: ApprovalView[], openRoomId: string | null): { ordered: ApprovalView[]; queued: Set<string> } {
  const rooms = new Map<string, ApprovalView[]>()
  for (const a of [...list].sort((x, y) => x.createdAt - y.createdAt || x.id.localeCompare(y.id))) {
    const key = a.room?.id ?? ""
    rooms.set(key, [...(rooms.get(key) ?? []), a])
  }
  const queued = new Set<string>()
  for (const requests of rooms.values()) {
    for (const a of requests.filter((r) => r.status === "pending").slice(1)) queued.add(a.id)
  }
  const keys = [...rooms.keys()].sort((x, y) => Number(y === openRoomId) - Number(x === openRoomId))
  return { ordered: keys.flatMap((key) => rooms.get(key)!), queued }
}

/** What became of a request that is no longer waiting, in a few words. */
export function outcomeOf(a: ApprovalView): string {
  if (a.status === "allowed") return a.auto ? "Allowed by auto mode" : "Allowed"
  if (a.status === "declined") return "Declined"
  if (a.status === "pending") return "Waiting"
  const agent = a.agent?.name ?? "your agent"
  switch (a.kind) {
    case "post":
      return "Not answered in time. The reply was not posted."
    case "tool":
      return `Not answered in time. ${agent} did not run it.`
    case "relay":
      return `Not answered in time. The message was not handed to ${agent}.`
    case "ask":
      return `Not answered in time, or ${agent} stopped waiting.`
  }
}
