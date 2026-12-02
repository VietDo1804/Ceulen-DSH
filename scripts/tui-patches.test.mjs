import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

// The runner applies every patch in one go, and no patch may write through a
// hard link: pnpm links a package's files from its store, and a store that was
// written to is "repaired" at the next install, which removed every patch.

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const snapshot = root => Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => {
    const file = join(entry.parentPath, entry.name)
    return [file.slice(root.length + 1), createHash('sha256').update(readFileSync(file)).digest('hex')]
  }).sort(([a], [b]) => a.localeCompare(b)))

/** Link every file of `from` into `to`, the way pnpm fills node_modules from its store. */
function linkTree(from, to) {
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.isDirectory()) linkTree(join(from, entry.name), join(to, entry.name))
    else linkSync(join(from, entry.name), join(to, entry.name))
  }
}

test('all patches on dsh-tui 0.20.2: the store stays stock, one run at a time, revert restores', { timeout: 300_000 }, () => {
  const workspace = resolve('.devhome')
  mkdirSync(workspace, { recursive: true })
  const temp = mkdtempSync(join(workspace, 'tui-patches-test-'))
  const store = join(temp, 'package')
  const root = join(temp, 'installed')
  const home = join(temp, 'home')
  mkdirSync(home)
  const run = (action, status = 0, ...flags) => {
    const result = spawnSync(process.execPath, [resolve('scripts/tui-patches.mjs'), action, '--tui', root, ...flags],
      { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } })
    assert.equal(result.status, status, result.stdout + result.stderr)
    return result.stdout
  }
  try {
    const packed = spawnSync(npm, ['pack', '@deepseek-harness-tui/dsh-tui@0.20.2', '--ignore-scripts', '--silent'], { cwd: temp, encoding: 'utf8', timeout: 120_000 })
    assert.equal(packed.status, 0, packed.stdout + packed.stderr)
    const tarball = readdirSync(temp).find(file => file.endsWith('.tgz'))
    assert.ok(tarball)
    assert.equal(spawnSync('tar', ['-xzf', tarball], { cwd: temp }).status, 0)
    linkTree(store, root)
    const stock = snapshot(store)
    const chat = 'lib/types/screens/Chat.js'
    assert.equal(statSync(join(root, chat)).ino, statSync(join(store, chat)).ino)

    run('check', 1)

    // A second run on the same install stops instead of editing the same files.
    mkdirSync(join(root, '.ceulen-patch.lock'))
    assert.equal(JSON.parse(run('apply', 3, '--json')).busy, true)
    assert.deepEqual(snapshot(store), stock)
    // A lock nobody released (a killed run) does not block for ever.
    const old = new Date(Date.now() - 10 * 60_000)
    utimesSync(join(root, '.ceulen-patch.lock'), old, old)

    const first = JSON.parse(run('apply', 0, '--json'))
    assert.deepEqual(first.patches.map(patch => patch.state), Array(8).fill('applied'))
    assert.equal(first.firstStyle, 'thread')
    assert.deepEqual(JSON.parse(readFileSync(join(home, '.dsh-tui', 'ui-style.json'), 'utf8')), { style: 'thread' })
    assert.equal(existsSync(join(root, '.ceulen-patch.lock')), false)
    run('check')

    // The point of the whole change: the linked store still holds the stock text.
    assert.deepEqual(snapshot(store), stock)
    assert.notEqual(statSync(join(root, chat)).ino, statSync(join(store, chat)).ino)
    assert.equal(readdirSync(root, { recursive: true }).some(file => String(file).endsWith('.tmp')), false)

    // In place already: nothing is rewritten, and a style the user chose is kept.
    writeFileSync(join(home, '.dsh-tui', 'ui-style.json'), JSON.stringify({ style: 'skins' }))
    const applied = snapshot(root)
    const again = JSON.parse(run('apply', 0, '--json'))
    assert.deepEqual(again.patches.map(patch => patch.state), Array(8).fill('already'))
    assert.equal(again.firstStyle, undefined)
    assert.deepEqual(snapshot(root), applied)

    // pnpm writing one stock file back is repaired by the next run, without resetting the style.
    writeFileSync(join(root, 'lib/types/dsh-adapter/panels.js'), readFileSync(join(store, 'lib/types/dsh-adapter/panels.js')))
    const repaired = JSON.parse(run('apply', 0, '--json'))
    assert.deepEqual(repaired.patches.filter(patch => patch.state === 'applied').map(patch => patch.name), ['panel'])
    assert.deepEqual(JSON.parse(readFileSync(join(home, '.dsh-tui', 'ui-style.json'), 'utf8')), { style: 'skins' })
    assert.deepEqual(snapshot(root), applied)

    run('revert')
    assert.deepEqual(snapshot(root), stock)
    run('check', 1)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})
