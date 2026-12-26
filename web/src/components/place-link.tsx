import * as React from "react"

import { addressOf, type Place } from "@/lib/address"

/**
 * A link to a room or a page of the app. A plain click goes there without loading the page again,
 * and anything else a browser does with a link works too, such as opening it in a new tab.
 */
export function PlaceLink({
  place,
  onFollow,
  onClick,
  ...props
}: Omit<React.ComponentProps<"a">, "href"> & {
  place: Place
  onFollow: () => void
}) {
  return (
    <a
      href={addressOf(place)}
      onClick={(e) => {
        onClick?.(e)
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey
        )
          return
        e.preventDefault()
        onFollow()
      }}
      {...props}
    />
  )
}
