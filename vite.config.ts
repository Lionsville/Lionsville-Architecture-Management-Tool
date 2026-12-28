import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { quickjsWasm } from './build/quickjsWasm'
import { oneElk } from './build/oneElk'
import { bundleBudget, WEB_BUDGET } from './build/bundleBudget'
import { bundleChecks } from './build/bundleChecks'
import { helpPage } from './build/helpPage'

export default defineConfig({
  // ELK once, as the worker, and a budget the build fails over: see the two
  // files in build/ for why each exists. And what the bundle holds, read off
  // what it emits — one React, nothing only Node has, no secret, every package
  // noticed: build/bundleChecks.ts.
  plugins: [
    react(), quickjsWasm(__dirname), oneElk(__dirname), bundleBudget(),
    bundleChecks({ root: __dirname, browser: true, notices: `${__dirname}/THIRD-PARTY-NOTICES.md` }),
  ],
  // Vite's own warning fires for every chunk over 500 kB, which this app has
  // always had, so nobody read it; the budget above is the one that fails.
  // Two pages: the app, and the help beside it (`help/index.html`), which loads
  // none of the app and opens with nothing open.
  build: {
    chunkSizeWarningLimit: WEB_BUDGET.file / 1000,
    rollupOptions: helpPage(__dirname),
  },
  // The workers are ES modules: they share code with the app, and Vite's default
  // (iife) cannot build a split. This belongs with the `{ type: 'module' }` the
  // shell constructs them with.
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 5200 },
  preview: { host: '127.0.0.1', port: 4180 },
})
