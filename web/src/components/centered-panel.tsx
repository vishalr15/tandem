import type { ReactNode } from "react"

import { Logo } from "@/components/logo"

/**
 * One glass pane in the middle of the screen, for signing in, joining and short notices:
 * the app's mark and name, an optional title, then the content.
 */
export function CenteredPanel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-4 py-10">
      <section className="glass flex w-full max-w-[400px] flex-col rounded-2xl px-7 pt-7 pb-8 max-sm:px-5">
        <Logo />
        {title && <h1 className="mt-7 type-display text-balance">{title}</h1>}
        <div className={title ? "mt-2 flex flex-col gap-4" : "mt-6 flex flex-col gap-4"}>{children}</div>
      </section>
      <nav aria-label="This site" className="mt-4 type-label text-muted-foreground">
        <a href="/privacy" className="underline decoration-muted-foreground underline-offset-2 hover:text-foreground">
          Privacy
        </a>
      </nav>
    </main>
  )
}
