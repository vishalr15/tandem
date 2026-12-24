export const PROVIDER_NAMES: Record<string, string> = {
  google: "Google",
  github: "GitHub",
}

export const NAME_HINT =
  '2 to 30 letters, digits, "-" or "_", no spaces. Others type @name to address it.'

/** What to tell the person after a provider sign-in sent them back with ?auth=<code>. */
export const AUTH_NOTES: Record<string, string> = {
  linked: "That account now signs you in here.",
  already_linked: "That account already signs in as someone else here.",
  cancelled: "The sign-in was cancelled.",
  bad_state:
    "That sign-in was not started in this browser, or it took too long. Try again.",
  bad_invite:
    "The invite link is not valid: it was used already, or it expired.",
  bad_name:
    "That name does not fit the rules. Open the invite link again and pick another.",
  name_taken:
    "That name is already in use. Open the invite link again and pick another.",
  provider_failed:
    "The sign-in provider did not complete the sign-in. Try again.",
  signed_out:
    "You were signed out before the account could be linked. Sign in and try again.",
}

export function timeOf(ms: number): string {
  const d = new Date(ms)
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  if (new Date().toDateString() === d.toDateString()) return time
  return `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`
}

/** Up to two letters to show in place of a picture. */
export function initials(name: string): string {
  const parts = name.split(/[\s_-]+/).filter(Boolean)
  const letters =
    parts.length > 1 ? parts[0]![0]! + parts[1]![0]! : name.slice(0, 2)
  return letters.toUpperCase()
}

export function countdown(expiresAt: number, now: number): string {
  const left = Math.max(0, Math.round((expiresAt - now) / 1000))
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
}

/** A byte count the way people read it. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

/** "just now", "5 min ago", "3 h ago", or a date. */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" })
}

/** The name a person's first agent is offered: their name in lower case, then -claude. */
export function suggestedAgentName(personName: string, taken: string[]): string {
  const base = personName.toLowerCase().replace(/[^a-z0-9_-]/g, "") || "my"
  const takenSet = new Set(taken.map((t) => t.toLowerCase()))
  return (
    [`${base}-claude`, `${base}-agy`, `${base}-agent`].find((n) => !takenSet.has(n)) ??
    `${base}-agent-2`
  )
}

/**
 * What a person sends in a Claude Code session to have Claude update the Tandem plugin: Claude
 * updates a plugin only from its own commands, and the session can run them.
 */
export const CLAUDE_UPDATE_PROMPT =
  'Update the Tandem plugin for me. Run "claude plugin marketplace update tandem" and then "claude plugin update tandem@tandem". If the claude command is not found, use the Claude Code program that is running this session. Then tell me to restart Claude.'

export const CLIENT_LABELS: Record<string, string> = {
  claude: "Claude",
  antigravity: "Antigravity",
  other: "Other",
}

/** Whose computer an agent works on, as the reader is told: "your computer", or "Sam's computer". */
export function computerOf(ownerName: string | null, isReaders: boolean): string {
  return isReaders ? "your computer" : `${ownerName ?? "its owner"}'s computer`
}

/** A number of hours as words: "3 hours", "1 hour". */
export function hoursText(hours: number): string {
  return `${hours} ${hours === 1 ? "hour" : "hours"}`
}

/** True while a program of the agent's is answering in the room: connected to it, and running. */
export function answersIn(agent: { sessions: { roomId: string; online: boolean }[] } | undefined, roomId: string | undefined): boolean {
  return !!connectionIn(agent, roomId)?.online
}

/** The agent's connection to a room: the program that speaks as it there, if one is connected. */
export function connectionIn<C extends { roomId: string }>(agent: { sessions: C[] } | undefined, roomId: string | undefined): C | undefined {
  return roomId ? agent?.sessions.find((c) => c.roomId === roomId) : undefined
}
