/*
 * The address of each place in the app, so that Back, Forward, a refresh, a bookmark and a shared
 * link all lead where the reader expects. A room goes by its code, which is random and stays the
 * same when the room is renamed. The code opens nothing by itself: only members can read a room.
 */

export type Place =
  | { kind: "room"; roomId: string | null }
  | { kind: "approvals" }
  | { kind: "archived" }
  | { kind: "settings" }

const ROOM = /^\/room\/([A-Za-z0-9_-]+)\/?$/
const PAGE = /^\/(approvals|archived|settings)\/?$/

/** The address of a place. With no room to show, that is the front of the app. */
export function addressOf(place: Place): string {
  if (place.kind !== "room") return `/${place.kind}`
  return place.roomId ? `/room/${place.roomId}` : "/"
}

/** The place an address leads to, or null when it is not one inside the app, such as an invite. */
export function placeOf(path: string): Place | null {
  if (path === "/") return { kind: "room", roomId: null }
  const room = ROOM.exec(path)
  if (room) return { kind: "room", roomId: room[1]! }
  const page = PAGE.exec(path)
  if (page) return { kind: page[1] as "approvals" | "archived" | "settings" }
  return null
}
