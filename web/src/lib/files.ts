/** What the room accepts as attachments. The server checks the same. */

export const MAX_FILE_BYTES = 20 * 1024 * 1024
export const MAX_FILES_PER_MESSAGE = 10

const ACCEPTED: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  log: "text/plain",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}

/** For the file picker's accept attribute. */
export const ACCEPT_ATTRIBUTE = Object.keys(ACCEPTED)
  .map((ext) => `.${ext}`)
  .join(",")

export const IMAGE_ACCEPT = ".png,.jpg,.jpeg,.gif,.webp"

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".")
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ""
}

/** Why a file cannot be attached, or an empty string when it can. */
export function refusalFor(file: File): string {
  if (!(extensionOf(file.name) in ACCEPTED)) {
    return `${file.name}: this kind of file cannot be attached. Images, PDFs, text, CSV, JSON, ZIP and Office files can.`
  }
  if (file.size > MAX_FILE_BYTES) return `${file.name} is over 20 MB.`
  if (file.size === 0) return `${file.name} is empty.`
  return ""
}

export function isImageName(name: string): boolean {
  return ["png", "jpg", "jpeg", "gif", "webp"].includes(extensionOf(name))
}

/** The type to send with a file, when the browser did not say. */
export function mimeFor(file: File): string {
  return file.type || ACCEPTED[extensionOf(file.name)] || "application/octet-stream"
}

/** A pasted image has no useful name: give it one. */
export function namedPaste(file: File): File {
  if (file.name && file.name !== "image.png") return file
  const ext = file.type.split("/")[1] ?? "png"
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")
  return new File([file], `pasted-${stamp}.${ext}`, { type: file.type })
}
