/**
 * Puts `text` on the clipboard and says whether it got there. Where the page may not use the
 * clipboard directly, it copies through a text box that is on the page only for that moment.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const box = document.createElement("textarea")
    box.value = text
    box.setAttribute("readonly", "")
    box.style.position = "fixed"
    box.style.opacity = "0"
    document.body.appendChild(box)
    box.select()
    let isCopied = false
    try {
      isCopied = document.execCommand("copy")
    } catch {
      // Nothing was copied.
    }
    box.remove()
    return isCopied
  }
}
