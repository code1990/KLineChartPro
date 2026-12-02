/**
 * Ambient declarations for `pine-script-ts` subpaths.
 *
 * `tsconfig.json` uses `moduleResolution: "Node"`, which predates `exports` and
 * therefore cannot see `pine-script-ts/worker-entry`. Declaring the module is
 * accurate for a side-effect import (there is nothing to type), and it keeps the
 * project off a global resolution change. The real file is resolved by the
 * bundler, and the browser acceptance run is what proves the mapping.
 */

declare module 'pine-script-ts/worker-entry'
