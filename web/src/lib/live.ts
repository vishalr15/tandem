/*
 * Fits what the page fetches together with what reached it live while the answer was on its way.
 * The answer is a picture of the room from a moment ago, so what came live is the newer of the two.
 */

interface Placed {
  id: number
  roomId: string
}

/**
 * The messages of a room once its newest page has been fetched. What arrived live meanwhile
 * stays after the page, and earlier messages the reader had loaded stay before it, as long as
 * the page joins up with them. `shown` may still hold another room's messages.
 */
export function joinPage<M extends Placed>(
  shown: M[],
  page: M[],
  roomId: string
): M[] {
  const here = shown.filter((m) => m.roomId === roomId)
  const first = page[0]
  const last = page[page.length - 1]
  if (!first || !last) return here
  const isJoined = here.some((m) => m.id >= first.id && m.id <= last.id)
  return [
    ...(isJoined ? here.filter((m) => m.id < first.id) : []),
    ...page,
    ...here.filter((m) => m.id > last.id),
  ]
}

interface Counted {
  unread: number
  mentions: number
  lastMessage: { createdAt: number } | null
}

/**
 * A fetched room with the counts the reader should see. `isJustRead`: the reader has read it
 * here and the server had not heard so when it answered.
 */
export function keepCounts<R extends Counted>(
  fetched: R,
  shown: R | undefined,
  isJustRead: boolean
): R {
  if (isJustRead)
    return {
      ...fetched,
      unread: shown?.unread ?? 0,
      mentions: shown?.mentions ?? 0,
    }
  if (
    !shown ||
    (shown.lastMessage?.createdAt ?? 0) <= (fetched.lastMessage?.createdAt ?? 0)
  )
    return fetched
  return {
    ...fetched,
    lastMessage: shown.lastMessage,
    unread: Math.max(fetched.unread, shown.unread),
    mentions: Math.max(fetched.mentions, shown.mentions),
  }
}

/** The fetched requests that wait for the reader, brought up to date with those `heard` of live meanwhile. */
export function keepRequests<A extends { id: string; status: string }>(
  fetched: A[],
  heard: Map<string, A>
): A[] {
  return [
    ...fetched.filter((a) => !heard.has(a.id)),
    ...[...heard.values()].filter((a) => a.status === "pending"),
  ]
}

/**
 * How many chats have something new for the reader, for the name of the browser tab: an unread
 * message, or a request that waits for their OK. Each chat counts once, however much is in it.
 * In a muted one only messages that tag the reader are news, and in an archived one none are.
 */
export function chatsWithNews(
  rooms: {
    id: string
    archived: boolean
    muted: boolean
    unread: number
    mentions: number
  }[],
  requests: { room: { id: string } | null }[]
): number {
  const asking = new Set(requests.map((a) => a.room?.id))
  return rooms.filter(
    (r) =>
      asking.has(r.id) || (!r.archived && (r.muted ? r.mentions : r.unread) > 0)
  ).length
}

/** The name of the browser tab: how many chats have news, then where the reader is. */
export function tabTitle(chats: number, where: string): string {
  const count = chats > 99 ? "(99+) " : chats ? `(${chats}) ` : ""
  return `${count}${where ? `${where} · ` : ""}Tandem`
}
