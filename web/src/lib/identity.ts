import type { UserKind } from "@/lib/types"

const HUES = ["slate", "sage", "sand", "mauve", "teal", "violet"] as const

/** The id whose hue someone wears: a person's own, or for an agent its owner's. */
export function identityKey(who: { id: string; kind: UserKind; ownerId: string | null }): string {
  return who.kind === "agent" ? (who.ownerId ?? who.id) : who.id
}

/** One of the six identity hues, picked from an id so the same person always gets the same one. */
export function hueFor(key: string): string {
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `var(--identity-${HUES[(hash >>> 0) % HUES.length]})`
}
