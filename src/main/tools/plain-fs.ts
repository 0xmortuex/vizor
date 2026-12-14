/**
 * Electron's `fs` opens every `*.asar` file as an archive, so a broken one (an installer's leftover in Temp)
 * throws "Invalid package" and stops a whole scan or clean. The cleaner and the space viewer want files as
 * files: Electron's untouched `original-fs`. Plain Node (the tests) has no archives, so there it is `node:fs`.
 */
import nodeFs from 'node:fs'

// original-fs exists only inside Electron; a CommonJS require keeps the bundler from resolving it
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const plainFs: typeof nodeFs = process.versions.electron ? (require('original-fs') as typeof nodeFs) : nodeFs
