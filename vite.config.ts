/// <reference types="vite/client" />

import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'
import { defineConfig, type Plugin } from 'vite'
import solidPlugin from 'vite-plugin-solid'

const PINE_SCRIPT_WORKER_ID = 'virtual:pine-script-worker-source'
const PINE_SCRIPT_WORKER_RESOLVED = `\0${PINE_SCRIPT_WORKER_ID}`

/**
 * Inlines the Pine-like worker as a string.
 *
 * The worker must not be a separate asset: the library ships ESM and UMD, and
 * only a Blob URL behaves the same in both. Bundling `src/script/worker.ts`
 * here (rather than keeping a hand-written copy) guarantees the worker runs the
 * same evaluator as the main thread and fails the build if it stops compiling.
 */
function pineScriptWorkerSource (): Plugin {
  return {
    name: 'pine-script-worker-source',
    resolveId (id) {
      if (id === PINE_SCRIPT_WORKER_ID) return PINE_SCRIPT_WORKER_RESOLVED
      return null
    },
    async load (id) {
      if (id !== PINE_SCRIPT_WORKER_RESOLVED) return null
      const result = await build({
        entryPoints: [fileURLToPath(new URL('./src/script/worker-entry.ts', import.meta.url))],
        bundle: true,
        write: false,
        format: 'esm',
        target: 'es2020',
        minify: true,
        legalComments: 'none'
      })
      const source = result.outputFiles[0]?.text
      if (typeof source !== 'string' || source.length === 0) {
        throw new Error('The Pine script worker bundle is empty.')
      }
      return `export default ${JSON.stringify(source)}`
    }
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [solidPlugin({ hot: mode !== 'test' }), pineScriptWorkerSource()],
  test: {
    environment: 'jsdom',
    globals: true
  },
  build: {
    cssTarget: 'chrome61',
    sourcemap: true,
    rollupOptions: {
      external: ['klinecharts'],
      output: {
        assetFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'style.css') {
            return 'klinecharts-pro.css'
          }
        },
        globals: {
          klinecharts: 'klinecharts'
        },
      },
    },
    lib: {
      entry: './src/index.ts',
      name: 'klinechartspro',
      fileName: (format) => {
        if (format === 'es') {
          return 'klinecharts-pro.js'
        }
        if (format === 'umd') {
          return 'klinecharts-pro.umd.js'
        }
      }
    }
  }
}))
