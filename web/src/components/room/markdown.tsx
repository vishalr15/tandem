import * as React from "react"
import { Check, Copy } from "lucide-react"
import Markdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"

import { languageLabel } from "@/components/room/code-snippet"

/** The few parts of a Markdown tree this file walks. */
interface TreeNode {
  type: string
  value?: string
  children?: TreeNode[]
  data?: Record<string, unknown>
}

const MENTION = /@([A-Za-z0-9][A-Za-z0-9_-]{1,29})/g
const SAFE_URL = /^(https?:|mailto:)/i

/**
 * Turns "@name" in text into a highlighted span when `name` is a member of the room.
 * Code, inline code and links are left as written.
 */
function remarkMentions(names: Set<string>) {
  const split = (value: string): TreeNode[] => {
    const out: TreeNode[] = []
    let last = 0
    for (const m of value.matchAll(MENTION)) {
      const before = m.index > 0 ? value[m.index - 1]! : ""
      const name = m[1]!.toLowerCase()
      if (/[A-Za-z0-9_@-]/.test(before)) continue
      if (!names.has(name) && name !== "everyone") continue
      if (m.index > last) out.push({ type: "text", value: value.slice(last, m.index) })
      out.push({
        type: "mention",
        data: {
          hName: "span",
          hProperties: { className: ["mention"] },
          hChildren: [{ type: "text", value: m[0] }],
        },
      })
      last = m.index + m[0].length
    }
    if (last === 0) return [{ type: "text", value }]
    if (last < value.length) out.push({ type: "text", value: value.slice(last) })
    return out
  }
  const walk = (node: TreeNode) => {
    if (!node.children) return
    if (node.type === "link" || node.type === "linkReference") return
    node.children = node.children.flatMap((child) =>
      child.type === "text" && child.value ? split(child.value) : (walk(child), [child])
    )
  }
  return () => (tree: TreeNode) => walk(tree)
}

/** The parts of an HTML tree node a code block reads: its class names and its text. */
interface HastNode {
  type: string
  value?: string
  tagName?: string
  properties?: { className?: unknown }
  children?: HastNode[]
}

const textOf = (node: HastNode): string =>
  node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join("")

/** A fenced code block: its language and a copy button above the code. */
function CodeBlock({ node, children }: { node?: unknown; children?: React.ReactNode }) {
  const [copied, setCopied] = React.useState(false)
  const code = (node as HastNode | undefined)?.children?.find((c) => c.tagName === "code")
  const classes = Array.isArray(code?.properties?.className) ? code.properties.className.map(String) : []
  const language = classes.find((c) => c.startsWith("language-"))?.slice("language-".length) ?? ""
  const text = code ? textOf(code).replace(/\n$/, "") : ""
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="code-block">
      <div className="code-block-bar">
        <span>{language ? languageLabel(language) : "code"}</span>
        <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy the code"} title="Copy">
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}

const components: Components = {
  pre: ({ node, children }) => <CodeBlock node={node}>{children}</CodeBlock>,
  a: ({ href, children }) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // Pictures from elsewhere are not loaded: the alt text stands in.
  img: ({ alt }) => <span>{alt ? `[${alt}]` : ""}</span>,
}

/**
 * Message text in Markdown, with no raw HTML, safe links only, and @mentions marked. An agent's
 * text is set in the reading face.
 */
export function MessageMarkdown({ text, names, reading = false }: { text: string; names: Set<string>; reading?: boolean }) {
  const plugins = React.useMemo(() => [remarkGfm, remarkMentions(names)], [names])
  return (
    <div className={reading ? "message-md reading" : "message-md"}>
      <Markdown
        remarkPlugins={plugins}
        skipHtml
        components={components}
        urlTransform={(url) => (SAFE_URL.test(url) ? url : "")}
      >
        {text}
      </Markdown>
    </div>
  )
}
