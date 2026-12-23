import { Bot } from "lucide-react"
import { cn } from "cn"

import { initials } from "@/lib/format"
import { hueFor } from "@/lib/identity"
import type { UserKind } from "@/lib/types"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

/** Box size and, for an agent's rounded square, the corner radius that suits it. */
const SIZES = {
  xs: { box: "size-5 text-[9px]", corner: "rounded-[6px] after:rounded-[6px]" },
  sm: { box: "size-[26px] text-[10px]", corner: "rounded-[8px] after:rounded-[8px]" },
  default: { box: "size-[30px] text-[11px]", corner: "rounded-[9px] after:rounded-[9px]" },
  lg: { box: "size-10 text-[13px]", corner: "rounded-[11px] after:rounded-[11px]" },
  xl: { box: "size-16 text-lg", corner: "rounded-[16px] after:rounded-[16px]" },
} as const

/**
 * A member's photo, or their initials (a person, in a circle) or a robot mark (an agent, in a
 * rounded square), on their identity hue, with a dot when their presence is known.
 */
export function MemberAvatar({
  name,
  kind,
  online,
  avatarUrl,
  identity,
  size = "default",
  className,
}: {
  name: string
  kind: UserKind
  online?: boolean
  avatarUrl?: string | null
  /** The id whose hue the avatar wears: the person's, or the agent owner's. */
  identity?: string | null
  size?: keyof typeof SIZES
  className?: string
}) {
  const dot = size === "xs" || size === "sm" ? "size-2" : size === "xl" ? "size-3.5" : "size-2.5"
  const agent = kind === "agent"
  const corner = agent ? SIZES[size].corner : ""
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar className={cn(SIZES[size].box, corner)}>
        {avatarUrl && <AvatarImage src={avatarUrl} alt="" className={corner} />}
        <AvatarFallback
          className={cn("font-semibold text-identity-label", corner)}
          style={{ backgroundColor: hueFor(identity ?? name) }}
        >
          {agent ? <Bot className="size-[58%]" aria-hidden /> : initials(name)}
        </AvatarFallback>
      </Avatar>
      {online !== undefined && (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 rounded-full ring-2 ring-surface",
            dot,
            online ? "bg-online" : "bg-muted-foreground"
          )}
        />
      )}
    </span>
  )
}
