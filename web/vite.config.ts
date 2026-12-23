import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// The room server that /api, /auth and /ws are passed on to while developing.
const roomServer = process.env.ROOM_SERVER ?? "http://localhost:8787"

// The Host and Origin headers are passed on unchanged, because the room server
// refuses a request whose Origin names another host.
const proxy = {
  "/api": { target: roomServer },
  "/auth": { target: roomServer },
  "/ws": { target: roomServer, ws: true },
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  // The app, and the privacy page as plain HTML that reads without script.
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        privacy: resolve(import.meta.dirname, "privacy.html"),
      },
    },
  },
  server: { port: 5199, strictPort: true, proxy },
  preview: {
    port: 5199,
    strictPort: true,
    proxy,
    // The policy the room server sends with the page, so a preview shows what it would block.
    headers: {
      "Content-Security-Policy":
        process.env.PREVIEW_CSP ??
        "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    },
  },
})
