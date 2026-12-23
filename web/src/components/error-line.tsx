/** An error under a form or a button. Renders nothing while there is none. */
export function ErrorLine({ text }: { text: string }) {
  if (!text) return null
  return (
    <p role="alert" className="type-body-sm text-destructive">
      {text}
    </p>
  )
}
