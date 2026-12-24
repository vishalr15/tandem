import * as React from "react"

import { messageOf } from "@/lib/api"
import { inLine } from "@/lib/approvals"
import { store, useRoom } from "@/lib/store"
import type { ApprovalView } from "@/lib/types"
import { ApprovalCard, useNow } from "@/components/room/approval-stack"
import { PageFrame } from "@/components/room/pane-header"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

/** Every request for the signed-in person's answer: waiting ones first, then what was decided. */
export function ApprovalsPage({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const { approvals } = useRoom()
  const [tab, setTab] = React.useState<"pending" | "decided">("pending")
  const [decided, setDecided] = React.useState<ApprovalView[] | null>(null)
  const [error, setError] = React.useState("")
  const now = useNow(tab === "pending" && approvals.some((a) => a.kind === "tool" || a.kind === "post"))

  const load = React.useCallback((status: "pending" | "decided") => {
    store.loadApprovals(status).then(
      (list) => {
        setError("")
        if (status === "decided") setDecided(list)
      },
      (err) => setError(messageOf(err))
    )
  }, [])

  React.useEffect(() => load(tab), [tab, load])

  // What waits is answered room by room, in the order it was asked.
  const waiting = inLine(approvals, null)
  const list = tab === "pending" ? waiting.ordered : (decided ?? [])

  return (
    <PageFrame
      title="Needs your OK"
      onOpenSidebar={onOpenSidebar}
      tools={
        <Tabs value={tab} onValueChange={(v) => setTab(v as "pending" | "decided")}>
          <TabsList>
            <TabsTrigger value="pending">Waiting{approvals.length ? ` · ${approvals.length}` : ""}</TabsTrigger>
            <TabsTrigger value="decided">Decided</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
        <div className="mx-auto flex max-w-2xl flex-col gap-3 px-4 py-6 md:px-8 md:py-8">
          <p className="type-body-sm text-muted-foreground">
            Only you see these. They are about your agent: messages others addressed to it, questions it asks you,
            tools it wants to run, and replies held for your OK. A room's requests are answered in the order they were
            made.
          </p>
          {error && (
            <p role="alert" className="type-body-sm text-destructive">
              {error}
            </p>
          )}
          {tab === "decided" && decided === null && !error && <p className="type-body-sm text-muted-foreground">Loading…</p>}
          {list.length === 0 && (tab === "pending" || decided !== null) && (
            <p className="py-10 text-center type-body-sm text-muted-foreground">
              {tab === "pending" ? "Nothing is waiting for you." : "Nothing decided yet."}
            </p>
          )}
          {list.map((a) => (
            <ApprovalCard
              key={a.id}
              approval={a}
              now={now}
              queued={tab === "pending" && waiting.queued.has(a.id)}
              onDecided={() => tab === "decided" && load("decided")}
            />
          ))}
        </div>
    </PageFrame>
  )
}
