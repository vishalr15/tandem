import { api, messageOf } from "@/lib/api"
import { store } from "@/lib/store"
import { PROVIDER_NAMES } from "@/lib/format"
import { Button } from "@/components/ui/button"

/** Google's "G" in its own four colours, as its sign-in buttons show it. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden className="size-[18px]">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

const MARKS: Record<string, () => React.JSX.Element> = { google: GoogleMark }

/**
 * One button per sign-in provider the server offers, with the provider's mark where it has
 * one. A press sends the browser to the provider; `body` says why: nothing to sign in, an
 * invite to join, or `link` to add an account.
 */
export function ProviderButtons({
  providers,
  label,
  body,
  onError,
  primary = false,
}: {
  providers: string[]
  /** The words before the provider's name, or the whole label made from that name. */
  label: string | ((provider: string) => string)
  body: () => Record<string, unknown>
  onError: (message: string) => void
  /** Draws the buttons as the screen's main action. */
  primary?: boolean
}) {
  async function start(provider: string) {
    try {
      const data = await api<{ url: string }>(
        "POST",
        `/api/auth/${provider}/start`,
        body()
      )
      store.rememberPlace()
      window.location.assign(data.url)
    } catch (err) {
      onError(messageOf(err))
    }
  }

  return (
    <>
      {providers.map((p) => {
        const Mark = MARKS[p]
        return (
          <Button
            key={p}
            type="button"
            variant={primary ? "default" : "outline"}
            size={primary ? "lg" : "default"}
            className={primary ? "w-full gap-2.5" : "gap-2"}
            onClick={() => void start(p)}
          >
            {Mark && <Mark />}
            {typeof label === "function" ? label(PROVIDER_NAMES[p] ?? p) : `${label} ${PROVIDER_NAMES[p] ?? p}`}
          </Button>
        )
      })}
    </>
  )
}
