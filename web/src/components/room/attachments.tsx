import * as React from "react"
import {
  Download,
  ExternalLink,
  File,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Presentation,
} from "lucide-react"
import { cn } from "cn"

import { sizeOf } from "@/lib/format"
import type { FileView } from "@/lib/types"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"

/** The mark for a document's type, from its name. */
function FileIcon({ name, className }: { name: string; className?: string }) {
  const n = name.toLowerCase()
  if (n.endsWith(".zip"))
    return <FileArchive className={className} aria-hidden />
  if (/\.(csv|xlsx)$/.test(n))
    return <FileSpreadsheet className={className} aria-hidden />
  if (n.endsWith(".pptx"))
    return <Presentation className={className} aria-hidden />
  if (/\.(json|log)$/.test(n))
    return <FileCode className={className} aria-hidden />
  if (/\.(pdf|txt|md|docx)$/.test(n))
    return <FileText className={className} aria-hidden />
  return <File className={className} aria-hidden />
}

const isPdf = (f: FileView) =>
  f.mime === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")

/** A document: its type, name and size, and a way to get it. A PDF opens in a new tab. */
export function FileCard({
  file,
  className,
}: {
  file: FileView
  className?: string
}) {
  const pdf = isPdf(file)
  return (
    <div
      className={cn(
        "flex w-72 max-w-full items-center gap-3 rounded-lg border bg-card px-3 py-2",
        className
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <FileIcon name={file.name} className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <a
          href={pdf ? file.url : `${file.url}?download=1`}
          target={pdf ? "_blank" : undefined}
          rel={pdf ? "noopener noreferrer" : undefined}
          className="block truncate type-body-sm font-medium hover:underline"
          title={file.name}
        >
          {file.name}
        </a>
        <span className="block type-label text-muted-foreground">
          {sizeOf(file.size)}
          {pdf ? " · PDF" : ""}
        </span>
      </span>
      {pdf && (
        <a
          href={file.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${file.name}`}
          className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ExternalLink className="size-4" />
        </a>
      )}
      <a
        href={`${file.url}?download=1`}
        aria-label={`Download ${file.name}`}
        className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Download className="size-4" />
      </a>
    </div>
  )
}

/** A message's files: pictures as thumbnails that open larger, the rest as file cards. */
export function Attachments({ files, alignEnd = false }: { files: FileView[]; alignEnd?: boolean }) {
  const [open, setOpen] = React.useState<FileView | null>(null)
  if (!files.length) return null
  const images = files.filter((f) => f.kind === "image")
  const documents = files.filter((f) => f.kind !== "image")

  return (
    <div className={cn("flex flex-col gap-2", alignEnd && "items-end")}>
      {images.length > 0 && (
        <div className={cn("flex flex-wrap gap-2", alignEnd && "justify-end")}>
          {images.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setOpen(f)}
              className="overflow-hidden rounded-lg border bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Open ${f.name}`}
            >
              <img
                src={f.url}
                alt={f.name}
                loading="lazy"
                className={cn(
                  "block object-cover",
                  images.length === 1 ? "max-h-60 max-w-80" : "size-32"
                )}
              />
            </button>
          ))}
        </div>
      )}
      {documents.length > 0 && (
        <div className={cn("flex flex-wrap gap-2", alignEnd && "justify-end")}>
          {documents.map((f) => (
            <FileCard key={f.id} file={f} />
          ))}
        </div>
      )}
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="flex max-h-[95dvh] w-auto max-w-[95vw] flex-col gap-3 p-3 sm:max-w-[90vw]">
          {open && (
            <>
              <img
                src={open.url}
                alt={open.name}
                className="max-h-[80dvh] max-w-full self-center rounded-md object-contain"
              />
              <div className="flex items-center gap-3 pr-8">
                <div className="min-w-0 flex-1">
                  <DialogTitle className="truncate type-body-sm">
                    {open.name}
                  </DialogTitle>
                  <DialogDescription className="type-label">
                    {sizeOf(open.size)}
                  </DialogDescription>
                </div>
                <a
                  href={`${open.url}?download=1`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 type-body-sm hover:bg-muted"
                >
                  <Download className="size-4" /> Download
                </a>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
