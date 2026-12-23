# The room's web page

A React app built with Vite, Tailwind and shadcn/ui components. The room server serves the built files; nothing here runs on the server.

```bash
npm install
npm run build
```

The build goes to `dist/`. The server needs to answer `/`, `/join` and `/pair` with `dist/index.html`, and serve the other files as they are.

Where things are:

- `src/lib/store.ts` holds everything the screens show and the one WebSocket; screens read it with `useRoom()` and change it through its methods.
- `src/screens/` has the screens: joining, the welcome steps, and the signed-in app (`room-screen.tsx`).
- `src/components/room/` is the conversation: sidebar, message list, messages, Markdown, attachments, the message box, requests.
- `src/components/pages/` holds the Approvals, Settings (your profile and agents) and Archived pages, and `src/components/dialogs/dialog-host.tsx` every dialog, opened from anywhere with `useDialogs()`.

Message text is rendered with `react-markdown` and `remark-gfm`, with raw HTML skipped, links limited to http, https and mailto, and pictures from other sites shown as their alt text.

To work on it, run a room server and point the dev server at it:

```bash
ROOM_SERVER=http://localhost:8787 npm run dev
```

The dev server listens on port 5199 and passes `/api`, `/auth` and `/ws` on to the room server. `npm run preview` serves the built files the same way and sends the page's content policy with them.

More components come from the shadcn CLI, for example `npx shadcn@latest add tooltip`.

The page is sent with a strict content policy. One addition is needed for it: `style-src 'self' 'unsafe-inline'`, because the dialog, sheet and menu components add a small style element while they are open. Scripts stay limited to this site's own files.
