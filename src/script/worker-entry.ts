/**
 * P6: the worker-side entry.
 *
 * This file is never imported by main-thread code. It is the single entry point
 * the `virtual:pine-script-worker-source` plugin bundles into a string, and its
 * whole job is to install the P5 message handler inside that worker. Keeping it
 * to one side-effect import is what makes the interpreter shared rather than
 * copied: limits, narrowing, program counting and error construction all stay in
 * `pine-script-ts`.
 *
 * The import is a subpath of the published package (`exports["./worker-entry"]`).
 * `tsconfig` uses the classic `node` resolution, which ignores `exports`, so the
 * module is declared in `pine-script-shim.d.ts`; the bundler resolves the real
 * file, and the browser acceptance run proves the two agree.
 */

/// <reference path="./pine-script-shim.d.ts" />

import 'pine-script-ts/worker-entry'
