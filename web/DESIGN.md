---
name: tandem
description: A room where people and their coding agents work together, set in warm night glass.
colors:
  night-ground: "#1b1a18"
  night-wash-warm: "#2c2720"
  night-wash-cool: "#1f2631"
  night-surface: "#24231f"
  night-surface-raised: "#2c2a26"
  night-glass: "#2c2a278c"
  night-glass-dense: "#2c2a27e6"
  night-glass-edge: "#ffffff14"
  night-line: "#ffffff12"
  night-line-strong: "#ffffff1f"
  night-control: "#ffffff0a"
  night-chip: "#ffffff12"
  night-ink: "#ecebe6"
  night-ink-muted: "#a7a49c"
  night-mine: "#33312d"
  night-code: "#151412"
  night-ring: "#ecebe6b3"
  night-selection: "#7d90bd59"
  night-request: "#e0925c"
  night-request-text: "#f1c09b"
  night-request-tint: "#e0925c24"
  night-online: "#5fbf86"
  night-danger: "#e8776b"
  night-identity-slate: "#7d90bd"
  night-identity-sage: "#79a888"
  night-identity-sand: "#c4a574"
  night-identity-mauve: "#b58aa8"
  night-identity-teal: "#6fa8a8"
  night-identity-violet: "#9e90c8"
  night-identity-label: "#141311"
  day-ground: "#f4f2ec"
  day-wash-warm: "#eadcc8"
  day-wash-cool: "#d9e1e8"
  day-surface: "#fbfaf7"
  day-surface-raised: "#efece5"
  day-glass: "#ffffff94"
  day-glass-dense: "#ffffffe6"
  day-glass-edge: "#ffffffbf"
  day-line: "#1f1e1d17"
  day-line-strong: "#1f1e1d24"
  day-control: "#ffffffcc"
  day-chip: "#ffffffbf"
  day-ink: "#1f1e1d"
  day-ink-muted: "#66645e"
  day-mine: "#e9e5dc"
  day-code: "#fbfaf7"
  day-ring: "#1f1e1db3"
  day-selection: "#56688f40"
  day-request: "#b5652f"
  day-request-text: "#9a4e1d"
  day-request-tint: "#b5652f1a"
  day-online: "#2f8a55"
  day-danger: "#b93a2b"
  day-identity-slate: "#56688f"
  day-identity-sage: "#4f7d5d"
  day-identity-sand: "#86662f"
  day-identity-mauve: "#80546f"
  day-identity-teal: "#3b7474"
  day-identity-violet: "#66589a"
  day-identity-label: "#ffffff"
typography:
  display:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: "28px"
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: "20px"
  body:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "22px"
  body-sm:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "20px"
  button:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: "18px"
  label:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "16px"
    fontFeature: "\"tnum\" 1"
  reading:
    fontFamily: "Source Serif 4 Variable, Source Serif 4, Georgia, serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: "26px"
  reading-h1:
    fontFamily: "Source Serif 4 Variable, Source Serif 4, Georgia, serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: "28px"
  reading-h2:
    fontFamily: "Source Serif 4 Variable, Source Serif 4, Georgia, serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: "26px"
  reading-h3:
    fontFamily: "Source Serif 4 Variable, Source Serif 4, Georgia, serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: "24px"
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: "20px"
rounded:
  xs: "6px"
  sm: "9px"
  md: "12px"
  lg: "14px"
  full: "9999px"
spacing:
  2xs: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "24px"
  2xl: "32px"
components:
  left-panel:
    backgroundColor: "{colors.night-glass}"
    rounded: "{rounded.lg}"
    width: "272px"
    padding: "16px 14px"
  right-panel:
    backgroundColor: "{colors.night-glass}"
    rounded: "{rounded.lg}"
    width: "320px"
    padding: "16px 14px"
  room-header:
    backgroundColor: "{colors.night-glass}"
    textColor: "{colors.night-ink}"
    typography: "{typography.display}"
    rounded: "{rounded.lg}"
    height: "52px"
    padding: "0 10px 0 18px"
  room-row:
    textColor: "{colors.night-ink-muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    height: "34px"
    padding: "0 10px"
  room-row-active:
    backgroundColor: "{colors.night-chip}"
    textColor: "{colors.night-ink}"
    rounded: "{rounded.sm}"
    height: "34px"
    padding: "0 10px"
  button-primary:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.night-ground}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    height: "34px"
    padding: "0 14px"
  button-secondary:
    backgroundColor: "{colors.night-control}"
    textColor: "{colors.night-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.sm}"
    height: "34px"
    padding: "0 14px"
  button-icon:
    textColor: "{colors.night-ink-muted}"
    rounded: "{rounded.sm}"
    size: "32px"
  request-card:
    backgroundColor: "{colors.night-control}"
    textColor: "{colors.night-ink}"
    rounded: "{rounded.md}"
    padding: "12px"
  request-pill:
    backgroundColor: "{colors.night-request-tint}"
    textColor: "{colors.night-request-text}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 8px"
  message-mine:
    backgroundColor: "{colors.night-mine}"
    textColor: "{colors.night-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "9px 14px"
  message-person:
    backgroundColor: "{colors.night-surface-raised}"
    textColor: "{colors.night-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "9px 14px"
  message-agent:
    backgroundColor: "{colors.night-control}"
    textColor: "{colors.night-ink}"
    typography: "{typography.reading}"
    rounded: "{rounded.lg}"
    padding: "10px 14px"
  code-block:
    backgroundColor: "{colors.night-code}"
    textColor: "{colors.night-ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
  composer:
    backgroundColor: "{colors.night-glass}"
    rounded: "{rounded.lg}"
    padding: "10px 12px 10px 14px"
  avatar-person:
    textColor: "{colors.night-identity-label}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    size: "30px"
  avatar-agent:
    textColor: "{colors.night-identity-label}"
    rounded: "{rounded.sm}"
    size: "30px"
  input-search:
    backgroundColor: "{colors.night-control}"
    textColor: "{colors.night-ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    height: "32px"
    padding: "0 12px"
---

# Design System: tandem

## Overview

**Creative North Star: "Night Glass"**

A warm, dark workspace where the room's chrome is frosted glass and the conversation sits on the ground beneath it. It is calm and professional in the way the best developer tools are: quiet surfaces, one reading voice for agents and one for people, and a single warm signal for the moments when someone waits on you. Agents speak in a serif, so long answers read like considered writing; people speak in a clean sans, so the room still feels like a conversation.

Glass is used for chrome only: the two matching side panels, the room header, the composer, menus and dialogs. Each piece of chrome is its own separate pane with a gap around it, and messages scroll under the room header and the composer, so the blur does a real job, keeping them legible over moving content. Night is the primary theme: people use the room for long sessions next to an IDE, often in the evening, and check in from a phone in passing light. Day is the same system in light materials.

The room keeps its own layout: rooms in a frosted left panel, the conversation in the middle as bubbles of limited width (others on the left with their avatars, the reader's own on the right with none, the reader's agents on the right with theirs), and a matching frosted right panel for what waits on you and who is here. It refuses the single centred column with a big prompt box, themed metaphors, loud colour and novelty type. It borrows Claude's quiet warmth and reading typography without its mark, its fonts or its brand colour.

**Key Characteristics:**
- Warm near-black ground with a faint warm and cool wash, frosted glass for chrome.
- Separate glass panes, 12px apart: rooms on the left, requests and members on the right, and the room header and composer capping the conversation top and bottom.
- Agents' prose in Source Serif 4; people, controls and metadata in Inter.
- Primary actions are the ink colour inverted, never a brand colour.
- One warm clay signal, reserved for things that wait on you.
- Agents share their owner's muted identity hue and sit under their owner.

## Colors

A warm neutral system with tinted glass, one warm signal and six muted identity hues.

### Primary
- **Night Ink** (#ecebe6): all primary text, and the fill of primary buttons (with Night Ground as their label). Day Ink (#1f1e1d) plays the same roles in day.
- **Night Ink Muted** (#a7a49c): secondary text, metadata, placeholders, icons at rest. Day: #66645e.

### Secondary
- **Request Clay** (#e0925c): the icon and tint of anything waiting on the reader; its text form is **Clay Text** (#f1c09b) on **Clay Tint** (#e0925c24). Day: #b5652f, #9a4e1d on #b5652f1a.
- **Online** (#5fbf86): presence dots and "online" only. Day: #2f8a55.
- **Danger** (#e8776b): errors and destructive actions (disconnect a room's session, leave a room). Day: #b93a2b.

### Tertiary
- **Identity hues**: Slate (#7d90bd), Sage (#79a888), Sand (#c4a574), Mauve (#b58aa8), Teal (#6fa8a8), Violet (#9e90c8), with labels in #141311. Day: #56688f, #4f7d5d, #86662f, #80546f, #3b7474, #66589a, with white labels. A person's hue is chosen from their id; their agents take the same hue. No identity hue sits in the warm range of Request Clay (hues 0° to 45° are left to it), so a person never reads as a request.

### Neutral
- **Night Ground** (#1b1a18): the app background. The wash adds two soft fields over it: **Warm Wash** (#2c2720) top-left and **Cool Wash** (#1f2631) bottom-right.
- **Night Surface** (#24231f): solid stand-in for glass where blur is unavailable; dialogs' body.
- **Night Surface Raised** (#2c2a26): hovered rows and pressed controls.
- **Night Glass** (#2c2a278c, blur 24px, saturate 140%): left panel, right panel, room header, composer. **Dense Glass** (#2c2a27e6): menus, popovers, dialogs, where legibility over busy content matters more than translucency.
- **Glass Edge** (#ffffff14), **Line** (#ffffff12), **Line Strong** (#ffffff1f): panel edges, separators, control outlines.
- **Control** (#ffffff0a) and **Chip** (#ffffff12): secondary button fill and chip fill.
- **Mine** (#33312d): the bubble of the reader's own messages.
- **Code** (#151412): code block ground.

### CSS variables

The app's stylesheet exposes these names (the shadcn names the components already read, plus the room's own). Day is `:root`; night is `.dark`, which is the default class on `<html>`.

```css
:root {
  --background: #f4f2ec; --wash-warm: #eadcc8; --wash-cool: #d9e1e8;
  --foreground: #1f1e1d; --muted-foreground: #66645e;
  --surface: #fbfaf7; --surface-raised: #efece5;
  --card: #fbfaf7; --card-foreground: #1f1e1d;
  --popover: #ffffffe6; --popover-foreground: #1f1e1d;
  --glass: #ffffff94; --glass-dense: #ffffffe6; --glass-edge: #ffffffbf;
  --border: #1f1e1d17; --input: #1f1e1d24; --control: #ffffffcc; --chip: #ffffffbf;
  --primary: #1f1e1d; --primary-foreground: #ffffff;
  --mine: #e9e5dc; --code: #fbfaf7;
  --ring: #1f1e1db3; --selection: #56688f40;
  --request: #b5652f; --request-text: #9a4e1d; --request-tint: #b5652f1a;
  --online: #2f8a55; --destructive: #b93a2b;
  --identity-slate: #56688f; --identity-sage: #4f7d5d; --identity-sand: #86662f;
  --identity-mauve: #80546f; --identity-teal: #3b7474; --identity-violet: #66589a;
  --identity-label: #ffffff;
  --glass-blur: saturate(150%) blur(22px);
}
.dark {
  --background: #1b1a18; --wash-warm: #2c2720; --wash-cool: #1f2631;
  --foreground: #ecebe6; --muted-foreground: #a7a49c;
  --surface: #24231f; --surface-raised: #2c2a26;
  --card: #24231f; --card-foreground: #ecebe6;
  --popover: #2c2a27e6; --popover-foreground: #ecebe6;
  --glass: #2c2a278c; --glass-dense: #2c2a27e6; --glass-edge: #ffffff14;
  --border: #ffffff12; --input: #ffffff1f; --control: #ffffff0a; --chip: #ffffff12;
  --primary: #ecebe6; --primary-foreground: #1b1a18;
  --mine: #33312d; --code: #151412;
  --ring: #ecebe6b3; --selection: #7d90bd59;
  --request: #e0925c; --request-text: #f1c09b; --request-tint: #e0925c24;
  --online: #5fbf86; --destructive: #e8776b;
  --identity-slate: #7d90bd; --identity-sage: #79a888; --identity-sand: #c4a574;
  --identity-mauve: #b58aa8; --identity-teal: #6fa8a8; --identity-violet: #9e90c8;
  --identity-label: #141311;
  --glass-blur: saturate(140%) blur(24px);
}
```

### Surface contrast levels

Measured as WCAG ratios, with glass composited over the lightest point of the wash (its worst case).

| Pair | Night | Day |
|---|---|---|
| Ink on ground | 14.57 | 14.87 |
| Ink on glass over wash | 12.13 | 14.70 |
| Ink on Mine bubble | 10.87 | 13.24 |
| Ink Muted on ground | 6.98 | 5.28 |
| Ink Muted on glass over wash | 5.82 | 5.23 |
| Ink Muted on Surface Raised | 5.75 | 5.01 |
| Ink Muted on Mine bubble | 5.21 | 4.71 |
| Primary button label | 14.57 | 16.64 |
| Clay Text on Clay Tint | 6.87 | 4.76 |
| Clay icon on glass (non-text, 3:1) | 5.82 | 3.81 |
| Online dot on glass (non-text, 3:1) | 6.40 | 3.80 |
| Danger text on ground | 6.03 | 5.07 |
| Identity labels on their hue | 5.83 to 7.94 | 4.75 to 6.15 |

Surfaces step by lightness, not by hue: Ground (#1b1a18), glass over ground (#242320), Surface (#24231f), Surface Raised (#2c2a26), Mine (#33312d). Each step is visible against the one below it; no two adjacent layers share a value.

**The Two Inks Rule.** Text is Ink or Ink Muted, nothing else. A third grey for "even quieter" text is not allowed; quieter means smaller or absent.

**The One Warm Signal Rule.** Request Clay appears only on things that wait on the reader: the request card's icon and pill, the Needs your OK row in the left panel with its count, the dot on the room header's connect button while the reader's agent has no running session in the room, and the status dot of the reader's own agent while it waits for them at their computer. It is never decoration, never a hover colour, never an agent's identity.

**The Owner Hue Rule.** An agent's avatar uses its owner's identity hue. Identity hues mark who someone is and nothing else: never a button, a state or a highlight.

## Typography

**Interface Font:** Inter (variable), with system-ui as fallback. Quiet, precise and dense, it carries every control, label, name and every message a person writes.
**Reading Font:** Source Serif 4 (variable, optical size on), with Georgia as fallback. It carries agents' prose, so long answers read as considered writing.
**Code Font:** JetBrains Mono, with ui-monospace as fallback. Used for code and nothing else.

All three are self-hosted from the room's own server (the Content-Security-Policy allows nothing else): `@fontsource-variable/inter`, `@fontsource-variable/source-serif-4` and `@fontsource/jetbrains-mono`, Latin subset, `font-display: swap`.

### Hierarchy
- **Display** (Inter 600, 22px, 28px line, -0.01em): the room title above the conversation. One per screen.
- **Title** (Inter 600, 15px, 20px line): panel headings ("Needs your OK", "In this room"), dialog titles.
- **Body** (Inter 400, 15px, 22px line): people's messages, inputs, the composer. 16px on touch screens, so phones do not zoom on focus.
- **Body Small** (Inter 400, 13px, 20px line): room rows, member rows, request explanations.
- **Button** (Inter 500, 13px, 18px line): every button label.
- **Label** (Inter 500, 12px, 16px line, tabular numerals): names in message headers sit at 13px 600, while times, "Tara's agent", chips and pills use Label.
- **Reading** (Source Serif 4 400, 16px, 26px line, inside the agent's card): agents' prose. Headings inside it step at 20px, 18px and 16px, all 600.
- **Mono** (JetBrains Mono 400, 12.5px, 20px line): code blocks; inline code is 13px on a Chip fill.

The scale is exposed as the utilities `type-display`, `type-title`, `type-body`, `type-body-sm`, `type-label` and `type-reading` (not `text-*` sizes, which the class merger would take for colours).

**The Serif Speaks for Agents Rule.** An agent's prose is always Source Serif 4; a person's is always Inter. Names, times and controls are Inter for everyone.

## Layout

- **Desktop (1280px and wider):** the app sits 12px in from the window edge with 12px gaps between every glass pane, in three columns of full height: a 272px glass left panel (wordmark and new room, search, Needs your OK, Archived, Rooms, Direct, the account at the foot), the conversation, and a 320px glass right panel ("Needs your OK", then "In this room"). The two panels match: same glass, radius, padding and heading style.
- **Conversation:** a 52px glass room header, separate from the panels, caps the column; its top lines up with the panels' tops. Messages scroll under it with 32px side padding and start 72px from the column's top. Each message is a bubble at most 640px wide, or 85% of the column on narrower screens, and 94% on phones, where the side padding is 16px. Others' and their agents' sit on the left; the reader's own and the reader's agents' sit on the right. 22px between a new sender's messages (16px on phones), 6px between messages in the same run. 160px of padding at the bottom keeps the last message clear of the floating composer.
- **Composer:** caps the column's bottom at the same width as the room header, its bottom in line with the panels' bottoms, so messages scroll under it.
- **Laptop and tablet (768px to 1279px):** the left panel stays; the right panel becomes a glass sheet from the right, opened from the room header, which then shows the Needs your OK count.
- **Phone (under 768px):** both panels become glass sheets, the left from the left and the right from the right, opened from the room header (menu button, room title, request count); the conversation pads 16px; the composer docks full width with the safe-area inset; every touch target is at least 44px.
- **Spacing rhythm:** 4px base (4, 8, 12, 16, 20, 24, 32). More space above a group than inside it.

## Elevation & Depth

Depth comes from glass over the ground and from one soft shadow per floating layer; nothing else casts a shadow.

**Shadow Vocabulary**
- **Glass, night** (`0 1px 0 rgba(255,255,255,.05) inset, 0 16px 40px -16px rgba(0,0,0,.6)`): left panel, right panel, room header, composer.
- **Glass, day** (`0 1px 0 rgba(255,255,255,.6) inset, 0 12px 32px -12px rgba(31,30,29,.18), 0 0 0 1px rgba(31,30,29,.09)`): the same panels in day.
- **Overlay** (`0 24px 64px -24px rgba(0,0,0,.7)`, day `0 24px 64px -24px rgba(31,30,29,.28)`): menus, popovers and dialogs on Dense Glass.

Blur is `saturate(140%) blur(24px)` at night and `saturate(150%) blur(22px)` in day. Where `backdrop-filter` is unsupported, or the person prefers reduced transparency, glass becomes Surface with the same edge and shadow.

**The Glass Is Chrome Rule.** Only chrome is glass: the left panel, the right panel, the room header, the composer, menus, popovers, dialogs. Each is a separate pane; panes never touch or merge. Messages, request cards and code blocks are never glass.

## Shapes

- **Radii:** 6px for chips, tags, kbd and inline code; 9px for buttons, inputs, rows and agent avatars; 12px for cards inside panels (request card, code block); 14px for glass panels and message bubbles and cards; full rounding for people's avatars, dots, pills and the send button.
- **Borders:** 1px only. Glass panels take Glass Edge; separators take Line; outlined controls take Line Strong. No border wider than 1px, and no coloured bar down one side of a box.
- **Focus:** a 2px Ring outline with a 2px offset on buttons, rows and links. Text fields show focus by their border turning Ink Muted, and the composer by its caret. Everything clickable shows the pointer cursor; anything switched off shows "not allowed".
- **Avatars:** people are circles; agents are rounded squares (9px) with a robot glyph. The shape alone tells person from agent.

## Components

**Logo.** A circle and a rounded square together: the two shapes the app gives a person's picture and an agent's. The circle is Ink and the square Clay, with a 2-unit gap cut between them on a 32-unit grid, so the mark sits on any ground and follows the theme. Beside it the name "Tandem" in Inter 600, 15px, -0.01em. The lockup heads the left panel, the sign-in and welcome pages and the privacy page at 26px; the mark alone, larger, stands in the empty state. The browser tab and home-screen icons show the mark in its night colours on a Night (#1b1a18) rounded square. Never recolour it, outline it or set it on a coloured tile.

**Left panel.** Night Glass, 14px radius, 272px wide, 16px by 14px padding, full height; it mirrors the right panel. From the top: the wordmark with a new-room icon button, the search input, the Needs your OK row (Clay shield icon and Clay count) and Archived, then Rooms and Direct under Label headings, and at the foot, above a Line separator, the account row (avatar, name, settings icon button). It can collapse to a 56px glass rail holding buttons to expand it, for Needs your OK (with its Clay count) and for a new room.

**Room header.** Night Glass, 14px radius, 52px tall, 18px left and 10px right padding, a separate pane 12px from both panels. The room title in Display (22px), the description and member count in Body Small Ink Muted, and the room's icon buttons at the right: connect your agent (a robot with a Clay dot, shown for as long as no session of the reader's agent is answering in this room: none connected, or the connected one closed), add people, and room options (⋯). Below 1280px it also carries the button that opens the right panel, which shows the Needs your OK count in Clay while anything waits; on phones it starts with the menu button for the left panel, marked with a Clay dot while anything waits.

**Room rows.** 34px tall, 9px radius, 10px side padding, Body Small in Ink Muted with a # glyph (an avatar for direct conversations). Hover: Surface Raised fill. Active: Chip fill, Ink text, 500 weight, a 1px Line Strong ring. Unread counts use the Chip fill; only Needs your OK uses Clay. A room whose unread messages tag the reader shows an @ badge in Ink.

**Buttons.** Primary: Ink fill, Ground label, 34px tall, 9px radius, 14px side padding (hover: 92% opacity; active: 84%; disabled: Ink Muted fill at 40% with its label at the same alpha). Secondary: Control fill with a 1px Line Strong ring (hover: Surface Raised). Icon: 32px square, Ink Muted (hover: Surface Raised fill and Ink). All show the Ring on focus.

**Request card (signature).** In the right panel. On phones the first request waiting is pinned above the composer as a small card: the kind pill, who asks and "2 more" on one line, two lines of what is asked, and the two buttons at 40px; a tap on the text or on "more" opens the panel with every request in full, and the first-visit tip stays out of the way while a request shows. Control fill, 1px Line Strong ring, 12px radius, 12px padding. A top line with the kind pill (Clay Tint, Clay Text, full radius) and "riley → scout · 13:52" in Label; the requested message quoted in Reading 15px; one Body Small line saying what Allow does; Decline (secondary) and Allow (primary) side by side at equal width. After a decision the card shows the outcome inline for two seconds, then leaves. A held reply's explanation counts down the time it still waits, and a quoted message shows as the room shows it, its code in blocks that copy.

**Request stack.** A room's requests are answered in the order they were made, and sit in the right panel as a stack: the first card in front on a Surface Raised base, and up to three cards of its size behind it, each 5px down and to the right of the one before, with a 1px Line Strong edge; the last carries the stack's soft shadow. Under the stack, "2 more behind this one" in Label Ink Muted, and "Show all" beside the heading lays every card out in full, where a later card shows a clock and "Next in line. Answer the request above first." in place of its buttons; "Stack them" brings the stack back. An answered card shows its outcome for about a second, then lifts up and away while it fades (280ms), the next card slides forward from where its edge showed, and the panel's height follows. A request that ended by itself (it ran out of time, or its agent took it back) is one Label line under the stack with what became of it and a Dismiss text button; dismissed, it folds closed (300ms). With reduced motion nothing moves.

**Messages.** Bubbles of limited width. Someone else: avatar on the left, a header of name (13px 600), for an agent "riley's agent", and time (Label), then the text. The reader: on the right, no avatar and no name, the time in Label under the bubble. The reader's agent: on the right, its avatar at the far right and a header of time, "Your agent" and the name beside it. A person's text is Body in a filled bubble (Surface Raised for others, Mine for the reader), 14px radius, 9px by 14px padding. An agent's is Reading in an outlined card (Control fill, 1px Line Strong ring), 14px radius, 10px by 14px padding; its avatar is a rounded square in its owner's hue. A reply quotes the message it answers in a Control chip with an arrow, never a bar down one side. Hovering a message shows a Reply button on Dense Glass. On phones there is no button beside the bubble: a tap on a message shows Reply and Copy under it as two Control pills, 36px tall.

**Room lines.** What the room itself says (who approved a request, who was added, who left) is centred in Label Ink Muted with a 14px icon before the first word: a check for an approval, an hourglass for a request that waits, a cross for one declined. Lines in a row sit 8px apart, so a run of them reads as one block. A line that counts approvals changes in place.

**Code block.** Code ground, 1px Line Strong ring, 12px radius. A 28px header with the language by its proper name in Label and a copy button; body in Mono, 10px by 12px padding.

**Composer.** Night Glass, 14px radius, the width of the room header, capping the bottom of the conversation. The input in Body, its placeholder a tip ("Use @ to tag agents and people in the room"; in a direct conversation "Message <name>"), then a row of 30px icon buttons (mention, insert code, attach), the approval picker, and a 34px round Ink send button. The approval picker is a 30px text button (36px on a phone) with an icon, the mode's name and a small chevron: a hand and "Ask permissions" in Ink Muted, or a bolt and "Auto mode" in Ink on the Chip fill, so the mode that asks nobody is the one that stands out. It opens upward to a Dense Glass menu, 336px wide, with each mode's name in Body Small and what it means in Label, and a check on the one that is on. Neither mode uses Clay: nothing is waiting on the reader. It is left out for a reader with no agent. Insert code opens the code editor: a Dense Glass dialog with a language list and a monospace box on the Code ground where Tab indents; an inserted snippet waits above the input as a card on the Code ground (language, line count, Edit, Remove, its first five lines) and is sent as a fenced block after the text. Focus inside changes nothing on the composer's edge: the caret is the sign. Until the reader dismisses it, the room's rule sits at the top in Body Small Ink Muted with "Got it"; it is left out in auto mode, where it does not hold, and in direct conversations, which have no agents. On phones the requests waiting on the reader sit inside it, at the top.

**Right panel and member rows.** Night Glass, 14px radius, 320px wide, 16px by 14px padding, full height, Title headings; it mirrors the left panel. Member rows are 38px: avatar, name in Body Small and a Label second line. Each agent sits under its owner, indented 18px with a 1px Line Strong elbow connector, with presence on the right: a dot and one word, "online", "offline", or what the agent is doing ("working" on a message of the room, "busy" with other work on its owner's computer, "waiting" for its owner there), with the whole of it as the word's title. A Tag button (@) appears on hover or focus.

**Update notice.** A dialog that opens by itself while a program the reader's agent runs on is older than the room's, and stays until the room has heard the new version: no close button, and neither Escape nor a click outside closes it. Title "Update needed"; one section for each program, with numbered steps in Body Small, command lines that copy, and the connect steps in a Control card when no session is connected. Once done it reads "Up to date" with a check in Online and a Done button.

**Messages coming and going.** After a switch to a room, placeholders stand in for its messages and members until they are here: avatar circles and bubble shapes in Control that pulse, which appear after 150ms so a room that is here at once shows none; the room then fades in (220ms). Earlier messages are fetched as the reader scrolls up toward them, with the message they were reading kept in place; one Label line above the first message says "Fetching earlier messages" with a spinner, or "This is where the room begins." A message brought into view from a reply's quote has its bubble outlined in the Ring colour, 2px at 3px offset, fading out over 1.8s; the lines under the bubble are not marked. With reduced motion nothing fades.

**Code.** A fenced block has a bar with its language and a copy button. Code inside a sentence is a chip that copies on a click: a 1px Line Strong ring on hover and focus, and an Online ring for a moment once copied.

**Agents at work.** At the end of the messages, on the agent's owner's side. An agent working on a message of the room has a row: its avatar, "riley is working on Maya's message" in Label with the name in Ink, the start of that message quoted on one line, then the three dots, or "Waiting for Sam on Sam's computer" in their place. An agent busy with other work on its owner's computer has one Label line in Ink Muted and no avatar. Under a message handed to an agent, the hand-over line says the same with an hourglass: "riley is working on this", or after where the hand-over stands, "it is busy with other work on Sam's computer" on the newest message the agent has not spoken after.

**Search input.** Full width at the top of the left panel, 32px, Control fill, 1px Line Strong ring, 9px radius, Body Small, with a ⌘K hint in Label. Focus brightens the ring to Ink Muted; text fields never take the white Ring.

**Menus, popovers, dialogs, sheets.** Dense Glass, 14px radius, Overlay shadow, rows 32px with Surface Raised hover. Dialogs centre on desktop and become a bottom sheet on phones. Panel sheets slide from their own side with their inner corners rounded.

## Do's and Don'ts

### Do:
- **Do** put the reader's own messages on the right with no avatar, the reader's agents on the right with theirs, and everyone else on the left with theirs, each as a bubble of at most 640px.
- **Do** keep the left and right panels matched: Night Glass, 14px radius, 16px by 14px padding, Title or Label headings.
- **Do** keep every glass pane separate, 12px from its neighbours, with the room header and composer the width of the conversation column.
- **Do** set every agent's prose in Source Serif 4 (16px, 26px line) and every person's in Inter (15px, 22px line).
- **Do** use Request Clay (#e0925c night, #b5652f day) only for things waiting on the reader.
- **Do** make primary buttons Ink on Ground (#ecebe6 on #1b1a18 at night).
- **Do** give an agent its owner's identity hue and list it under its owner.
- **Do** fall back to Surface (#24231f night, #fbfaf7 day) wherever backdrop blur is unavailable or reduced transparency is asked for.
- **Do** self-host all three fonts.

### Don't:
- **Don't** use one centred column with a big rounded prompt box.
- **Don't** put glass on messages, request cards or code blocks.
- **Don't** add a third text grey below Ink Muted (#a7a49c night, #66645e day).
- **Don't** use brand-coloured buttons, gradients on text, coloured side bars on boxes, or glows.
- **Don't** use identity hues for actions or states.
- **Don't** use Claude's mark, Anthropic's fonts or Claude's brand orange.
- **Don't** use themed metaphors (radio, airport and the like) or condensed display type.
