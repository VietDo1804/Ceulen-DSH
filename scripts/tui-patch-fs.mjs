/**
 * How a TUI patch writes a file of the installed dsh-tui.
 *
 * pnpm hard-links a package's files from its store into `node_modules`. A
 * write through that link changes the store's copy as well. The next install
 * that imports dsh-tui (another plugin added to the profile, or an install in
 * any other profile on the same store) finds the store modified, downloads
 * the package again and writes the stock text back through the same link, so
 * every patch is gone in every profile at once.
 *
 * A patch therefore never writes into the file it found. It writes a new file
 * beside it and renames that over the old name: the patched file is its own
 * copy, and the store keeps the stock text.
 */
import { renameSync, rmSync, statSync, writeFileSync } from 'node:fs'

export function writeDetached(path, text) {
  let mode
  try {
    mode = statSync(path).mode & 0o777
  } catch {
    // A file the patch creates has no mode to keep.
  }
  const temp = `${path}.ceulen-${process.pid}.tmp`
  try {
    writeFileSync(temp, text, mode === undefined ? undefined : { mode })
    renameSync(temp, path)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}
