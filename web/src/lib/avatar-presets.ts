/**
 * Ready-made pictures for people and agents. Each is a small SVG drawn here. Picking one
 * turns it into a PNG in the browser, which is then uploaded like any picture, so the
 * server stores and serves it the same way.
 */

export interface AvatarPreset {
  id: string
  label: string
  svg: string
}

const WHITE = "#ffffff"

const frame = (bg: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="256" height="256"><rect width="64" height="64" fill="${bg}"/>${body}</svg>`

/** A five-pointed star centred in the picture. */
function star(outer: number, inner: number): string {
  const points: string[] = []
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = (Math.PI / 5) * i - Math.PI / 2
    points.push(`${(32 + r * Math.cos(a)).toFixed(1)},${(33 + r * Math.sin(a)).toFixed(1)}`)
  }
  return `<polygon points="${points.join(" ")}" fill="${WHITE}"/>`
}

export const PERSON_PRESETS: AvatarPreset[] = [
  {
    id: "sunrise",
    label: "Sunrise",
    svg: frame("#f59e0b", `<circle cx="32" cy="38" r="13" fill="${WHITE}"/><rect y="40" width="64" height="24" fill="#000" opacity=".2"/>`),
  },
  {
    id: "mountains",
    label: "Mountains",
    svg: frame("#0ea5e9", `<path d="M4 50 L22 22 L32 36 L41 25 L60 50 Z" fill="${WHITE}"/><path d="M22 22 L27 30 L17 30 Z" fill="#0ea5e9" opacity=".35"/>`),
  },
  {
    id: "waves",
    label: "Waves",
    svg: frame(
      "#14b8a6",
      [22, 32, 42]
        .map(
          (y, i) =>
            `<path d="M6 ${y} q6.5 -7 13 0 t13 0 t13 0 t13 0" fill="none" stroke="${WHITE}" stroke-width="4" stroke-linecap="round" opacity="${1 - i * 0.25}"/>`
        )
        .join("")
    ),
  },
  {
    id: "leaf",
    label: "Leaf",
    svg: frame(
      "#10b981",
      `<path d="M16 48 C16 26 30 16 50 15 C50 36 38 48 16 48 Z" fill="${WHITE}"/><path d="M19 45 L41 23" stroke="#10b981" stroke-width="2.5" stroke-linecap="round"/>`
    ),
  },
  {
    id: "moon",
    label: "Moon",
    svg: frame("#6366f1", `<circle cx="30" cy="33" r="17" fill="${WHITE}"/><circle cx="39" cy="26" r="15" fill="#6366f1"/><circle cx="48" cy="44" r="2" fill="${WHITE}"/><circle cx="52" cy="16" r="1.5" fill="${WHITE}"/>`),
  },
  { id: "star", label: "Star", svg: frame("#f43f5e", star(19, 8)) },
  {
    id: "planet",
    label: "Planet",
    svg: frame(
      "#8b5cf6",
      `<circle cx="32" cy="32" r="13" fill="${WHITE}"/><ellipse cx="32" cy="32" rx="25" ry="7" fill="none" stroke="${WHITE}" stroke-width="3" opacity=".8" transform="rotate(-20 32 32)"/>`
    ),
  },
  {
    id: "flower",
    label: "Flower",
    svg: frame(
      "#ec4899",
      [0, 72, 144, 216, 288]
        .map((deg) => `<ellipse cx="32" cy="20" rx="7" ry="11" fill="${WHITE}" transform="rotate(${deg} 32 32)"/>`)
        .join("") + `<circle cx="32" cy="32" r="6" fill="#ec4899"/>`
    ),
  },
]

type Eyes = "round" | "visor" | "square" | "happy"
type Top = "ball" | "bolt" | "twin" | "none"

/** A robot head: a white face on a coloured ground, with its own eyes, mouth and antenna. */
function robot(bg: string, eyes: Eyes, top: Top, mouth: "line" | "smile" | "grill"): string {
  const parts: string[] = []
  if (top === "ball") parts.push(`<rect x="30.5" y="9" width="3" height="10" fill="${WHITE}"/><circle cx="32" cy="9" r="4" fill="${WHITE}"/>`)
  if (top === "bolt") parts.push(`<path d="M34 6 L28 15 L32 15 L30 21 L37 12 L33 12 Z" fill="${WHITE}"/>`)
  if (top === "twin") {
    parts.push(`<path d="M24 19 L20 9" stroke="${WHITE}" stroke-width="3" stroke-linecap="round"/><path d="M40 19 L44 9" stroke="${WHITE}" stroke-width="3" stroke-linecap="round"/>`)
  }
  parts.push(`<rect x="11" y="28" width="5" height="12" rx="2" fill="${WHITE}" opacity=".8"/><rect x="48" y="28" width="5" height="12" rx="2" fill="${WHITE}" opacity=".8"/>`)
  parts.push(`<rect x="15" y="19" width="34" height="31" rx="9" fill="${WHITE}"/>`)
  if (eyes === "round") parts.push(`<circle cx="25" cy="32" r="4" fill="${bg}"/><circle cx="39" cy="32" r="4" fill="${bg}"/>`)
  if (eyes === "visor") parts.push(`<rect x="20" y="28" width="24" height="8" rx="4" fill="${bg}"/><circle cx="37" cy="32" r="2" fill="${WHITE}"/>`)
  if (eyes === "square") parts.push(`<rect x="21" y="28" width="8" height="7" rx="1.5" fill="${bg}"/><rect x="35" y="28" width="8" height="7" rx="1.5" fill="${bg}"/>`)
  if (eyes === "happy") {
    parts.push(
      `<path d="M21 33 q4 -5 8 0" fill="none" stroke="${bg}" stroke-width="3" stroke-linecap="round"/><path d="M35 33 q4 -5 8 0" fill="none" stroke="${bg}" stroke-width="3" stroke-linecap="round"/>`
    )
  }
  if (mouth === "line") parts.push(`<rect x="26" y="41" width="12" height="3" rx="1.5" fill="${bg}"/>`)
  if (mouth === "smile") parts.push(`<path d="M26 40 q6 5 12 0" fill="none" stroke="${bg}" stroke-width="3" stroke-linecap="round"/>`)
  if (mouth === "grill") parts.push([25, 29.5, 34, 38.5].map((x) => `<rect x="${x}" y="40" width="2.5" height="5" rx="1" fill="${bg}"/>`).join(""))
  return frame(bg, parts.join(""))
}

export const AGENT_PRESETS: AvatarPreset[] = [
  { id: "bot-violet", label: "Violet robot", svg: robot("#7c3aed", "round", "ball", "smile") },
  { id: "bot-sky", label: "Blue robot", svg: robot("#0284c7", "visor", "none", "line") },
  { id: "bot-teal", label: "Teal robot", svg: robot("#0d9488", "square", "twin", "grill") },
  { id: "bot-amber", label: "Amber robot", svg: robot("#d97706", "happy", "bolt", "smile") },
  { id: "bot-rose", label: "Rose robot", svg: robot("#e11d48", "round", "twin", "line") },
  { id: "bot-green", label: "Green robot", svg: robot("#16a34a", "visor", "ball", "grill") },
  { id: "bot-slate", label: "Grey robot", svg: robot("#475569", "square", "bolt", "smile") },
  { id: "bot-indigo", label: "Indigo robot", svg: robot("#4f46e5", "happy", "none", "line") },
]

/** The picture as an address an <img> can show. */
export const presetSrc = (p: AvatarPreset) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(p.svg)}`

/** Draws the picture at 256 pixels square and returns it as a PNG file ready to upload. */
export async function presetFile(p: AvatarPreset): Promise<File> {
  const img = new Image()
  img.src = presetSrc(p)
  await img.decode()
  const canvas = document.createElement("canvas")
  canvas.width = 256
  canvas.height = 256
  const context = canvas.getContext("2d")
  if (!context) throw new Error("This browser cannot draw the picture.")
  context.drawImage(img, 0, 0, 256, 256)
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture could not be made."))), "image/png")
  )
  return new File([blob], `${p.id}.png`, { type: "image/png" })
}
