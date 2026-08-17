import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fakeServer = path.resolve('test/fake-whu-mcp.py')
process.env.DSH_WHU_SERVER_PATH = fakeServer
process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-whu-test-'))

const { WhuMcpBackend } = await import('../src/backend.js')

test('WhuMcpBackend completes MCP stdio initialize/list/call', async () => {
  const backend = new WhuMcpBackend({ pythonCommand: 'python3', defaultTimeoutMs: 5000 })
  try {
    const tools = await backend.listTools()
    assert.deepEqual(tools.map(tool => tool.name), ['login_password', 'get_weather', 'get_seats'])
    const text = await backend.callTool('get_seats', { date: '2026-08-17', session_id: 'local' })
    assert.equal(text, 'fake:{"date": "2026-08-17", "session_id": "local"}')
    assert.equal(backend.status().running, true)
  } finally {
    await backend.dispose()
  }
})

test('WhuMcpBackend reports spawn failure instead of hanging', async () => {
  const backend = new WhuMcpBackend({ pythonCommand: 'definitely-not-a-python-binary', defaultTimeoutMs: 1000 })
  await assert.rejects(
    () => backend.callTool('get_weather', {}),
    /spawn|ENOENT|exited/i,
  )
  await backend.dispose()
})
