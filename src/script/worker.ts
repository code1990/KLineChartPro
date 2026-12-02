/**
 * P6: the main-thread worker factory.
 *
 * The package ships two formats (ESM and UMD) and only a Blob URL behaves the
 * same in both, so the worker travels as an inlined string rather than as a file
 * resolved against `import.meta.url` — which UMD does not have. The string is
 * produced at build time by the `virtual:pine-script-worker-source` plugin from
 * `worker-entry.ts`, so what runs in the worker is the reviewed entry that
 * imports `pine-script-ts`, not a copy of it.
 */

/// <reference path="./virtual-modules.d.ts" />

import type { WorkerPort } from 'pine-script-ts'

import workerSource from 'virtual:pine-script-worker-source'

/** The inlined worker bundle, exposed for the build-size assertion in tests. */
export const PINE_SCRIPT_WORKER_SOURCE: string = workerSource

/**
 * Creates one module worker. Returns `null` when the environment has no Worker
 * (SSR, jsdom, an old browser): the runtime then reports `E_WORKER_UNAVAILABLE`
 * and draws empty points instead of silently computing on the main thread.
 */
export function createPineScriptWorker (): WorkerPort | null {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null
  }
  let url: string
  let worker: Worker
  try {
    url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
    worker = new Worker(url, { type: 'module' })
  } catch {
    return null
  }
  return {
    postMessage: message => { worker.postMessage(message) },
    addEventListener: (type, listener) => { worker.addEventListener(type, listener as EventListener) },
    removeEventListener: (type, listener) => { worker.removeEventListener(type, listener as EventListener) },
    terminate: () => {
      worker.terminate()
      // The worker has copied the script by now; release the Blob URL so
      // repeated destroy/rebuild cycles do not accumulate object URLs.
      URL.revokeObjectURL(url)
    }
  }
}
