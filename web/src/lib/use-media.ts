import * as React from "react"

/** Widths at which the room's panels change: the left panel from `md`, the right from `xl`. */
export const MD = "(min-width: 768px)"
export const XL = "(min-width: 1280px)"

/** True while the media query matches, kept up to date as the window changes. */
export function useMedia(query: string): boolean {
  return React.useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(query)
      m.addEventListener("change", onChange)
      return () => m.removeEventListener("change", onChange)
    },
    () => window.matchMedia(query).matches
  )
}
