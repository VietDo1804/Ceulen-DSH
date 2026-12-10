import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { fetchGoChat } from './sync-opencode-go-catalog.mjs'

// Read-only drift check: public catalog + a fresh ACP session, no model requests.
// Pass --patch <path> to check a consumer's overlay as well.
const expected = (await fetchGoChat()).map(model => model.id).sort()

const env = { ...process.env }
delete env.DSH_SESSION_ID
const child = spawn('dsh', ['--profile', 'acp', ...process.argv.slice(2)], { env, stdio: ['pipe', 'pipe', 'inherit'] })
const done = once(child, 'close')
const lines = createInterface({ input: child.stdout })
const timeout = setTimeout(() => child.kill(), 20_000)
const send = (id, method, params) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
let verified = false
try {
  send(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} })
  for await (const line of lines) {
    const { id, method, error, result } = JSON.parse(line)
    if (method || (id !== 1 && id !== 2)) continue
    assert(!error, JSON.stringify(error))
    if (id === 1) {
      send(2, 'session/new', { cwd: process.cwd(), mcpServers: [] })
      continue
    }
    const control = result.configOptions.find(option => option.category === 'model' || option.id === 'model')
    const routes = control.options.flatMap(group => group.options ?? [group]).map(option => JSON.parse(option.value))
    const go = routes.filter(([provider]) => /^opencode-go(?:$|-)/.test(provider))
    assert(go.every(([provider]) => provider === 'opencode-go'), 'Duplicate OpenCode Go provider routes remain')
    assert.deepEqual(go.map(([, id]) => id).sort(), expected)
    verified = true
    break
  }
} finally {
  lines.close()
  child.stdin.end()
  const [code] = await done
  clearTimeout(timeout)
  assert.equal(code, 0, 'ACP exited unexpectedly')
}
assert(verified, 'ACP did not return a model picker')
console.log(`Verified ${expected.length} current chat models under opencode-go.`)
