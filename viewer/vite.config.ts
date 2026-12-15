import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const graphFile = fileURLToPath(new URL('../.generated/graph.json', import.meta.url))

/** publicDir is outside the module graph, so a re-extraction reaches the page only from here. */
const reloadOnExtract: Plugin = {
  name: 'ldx-reload-on-extract',
  configureServer(server) {
    server.watcher.add(graphFile)
    server.watcher.on('change', (file) => {
      if (file === graphFile) server.ws.send({ type: 'full-reload' })
    })
  },
}

// The config lives here rather than at the repository root: vitest picks up a root
// vite.config.ts from any nested directory, including the integration consumer app.
export default defineConfig({
  // --config leaves root at the cwd, and every npm script runs from the repository root.
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: '../.generated',
  plugins: [react(), reloadOnExtract],
  // publicDir only exists to serve the extracted graph in dev; the shipped server maps it itself.
  build: { outDir: '../dist/viewer', emptyOutDir: true, copyPublicDir: false },
})
