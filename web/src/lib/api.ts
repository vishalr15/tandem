/** An error answer from the room server, with its HTTP status and the server's error code. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string | undefined

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** Calls the room's JSON API as the signed-in person (the session cookie rides along). */
export async function api<T>(
  method: string,
  path: string,
  body?: unknown
): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string }
  }
  if (!res.ok) {
    throw new ApiError(
      data.error?.message ?? `The request failed (${res.status}).`,
      res.status,
      data.error?.code
    )
  }
  return data as T
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong."
}

/**
 * Sends one file as the raw request body, with its name in X-File-Name, and reports how
 * much has gone. Resolves with the server's JSON answer.
 */
export function upload<T>(
  path: string,
  file: File | Blob,
  name: string,
  onProgress?: (fraction: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", path)
    xhr.withCredentials = true
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream")
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(name))
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total)
    }
    xhr.onload = () => {
      let data: { error?: { code?: string; message?: string } } = {}
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        // The status says what went wrong.
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T)
      else
        reject(
          new ApiError(
            data.error?.message ?? `The upload failed (${xhr.status}).`,
            xhr.status,
            data.error?.code
          )
        )
    }
    xhr.onerror = () => reject(new ApiError("The upload did not reach the room.", 0))
    xhr.send(file)
  })
}
