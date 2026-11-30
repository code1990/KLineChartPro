/**
 * v1.8.3 Pine-like scripts, version 1: worker factory.
 *
 * The worker is a module worker built from a single inlined bundle of
 * `worker.ts`. Inlining matters here because the package ships two formats
 * (ESM and UMD): a separate worker file would have to be resolved against
 * `import.meta.url`, which UMD does not have, while a Blob URL works in both.
 *
 * The bundle is produced at build/test time by the `virtual:pine-like-worker-source`
 * plugin in `vite.config.ts` from `src/script/worker.ts`, so the code that runs
 * in the worker is the reviewed evaluator and not a copy of it.
 */

/// <reference path="./virtual-modules.d.ts" />
import type { PineLikeWorkerPort } from './runtime'

import workerSource from 'virtual:pine-like-worker-source'

/**
 * Creates one module worker. Returns `null` when the environment has no Worker
 * (SSR, jsdom, an old browser): the runtime then reports `E_UNAVAILABLE` and
 * draws empty points instead of silently computing on the main thread.
 */
export function createPineLikeScriptWorker (): PineLikeWorkerPort | null {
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
