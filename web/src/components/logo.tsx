import * as React from "react"
import { cn } from "cn"

/**
 * The app's mark: a circle and a rounded square together, the two shapes the app gives a
 * person's picture and an agent's. The circle takes the text colour and the square the clay
 * accent, so the mark follows the theme. Its size comes from `className`.
 */
export function LogoMark({ className }: { className?: string }) {
  // The square is cut back around the circle, so a gap shows between them on any ground.
  const cut = `logo-cut-${React.useId().replace(/:/g, "")}`
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden className={cn("size-[26px] shrink-0", className)}>
      <defs>
        <mask id={cut}>
          <rect width="32" height="32" fill="#fff" />
          <circle cx="11.5" cy="11.5" r="10" fill="#000" />
        </mask>
      </defs>
      <rect x="12.5" y="12.5" width="16" height="16" rx="4.75" className="fill-request" mask={`url(#${cut})`} />
      <circle cx="11.5" cy="11.5" r="8" fill="currentColor" />
    </svg>
  )
}

/** The mark with the app's name beside it, as it heads the sidebar and the sign-in pages. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.01em]", className)}>
      <LogoMark />
      Tandem
    </span>
  )
}
