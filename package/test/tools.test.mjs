import test from 'node:test'
import assert from 'node:assert/strict'

const { registerWhuTools, TOOL_SPECS, invokeWhuTool } = await import('../src/tools.js')

function mockBackend() {
  return {
    calls: [],
    async callTool(name, args) {
      this.calls.push({ name, args })
      return `ok:${name}:${JSON.stringify(args)}`
    },
  }
}

test('registers 14 agent tools and keeps image QR tool UI-only', () => {
  const registered = []
  const backend = mockBackend()
  const ctx = { tools: { register(def) { registered.push(def); return () => {} } } }
  registerWhuTools(ctx, backend, { toolPrefix: 'whu_' })
  assert.equal(registered.length, 14)
  assert.equal(TOOL_SPECS.length, 15)
  assert.ok(registered.some(tool => tool.name === 'whu_get_seats'))
  assert.ok(registered.some(tool => tool.name === 'whu_login_qr_poll'))
  assert.ok(!registered.some(tool => tool.name === 'whu_login_qr_image'))
})

test('invokeWhuTool can still call the UI-only image QR tool', async () => {
  const backend = mockBackend()
  const text = await invokeWhuTool(backend, 'whu_login_qr_image', {}, { toolPrefix: 'whu_' })
  assert.equal(text, 'ok:login_qr_image:{}')
  assert.equal(backend.calls[0].name, 'login_qr_image')
})

test('session tools auto-fill session_id=local', async () => {
  const backend = mockBackend()
  const registered = []
  const ctx = { tools: { register(def) { registered.push(def); return () => {} } } }
  registerWhuTools(ctx, backend, { toolPrefix: 'whu_' })
  const seats = registered.find(tool => tool.name === 'whu_get_seats')
  await seats.execute({ date: '2026-08-17', library: '总馆' }, {})
  assert.deepEqual(backend.calls[0].args, { date: '2026-08-17', library: '总馆', session_id: 'local' })
})

test('presentCall uses ContentBlock[] and presentResult falls back to meta.preview', async () => {
  const registered = []
  const backend = mockBackend()
  const ctx = { tools: { register(def) { registered.push(def); return () => {} } } }
  registerWhuTools(ctx, backend, { toolPrefix: 'whu_' })
  const weather = registered.find(tool => tool.name === 'whu_get_weather')

  const callView = weather.presentCall({})
  assert.equal(callView.card, 'generic')
  assert.ok(Array.isArray(callView.content))
  assert.deepEqual(callView.content, [{ type: 'text', text: '{}' }])

  const replayedResult = { isError: false, content: [], meta: { preview: '回放摘要' } }
  const resultView = weather.presentResult({}, replayedResult)
  assert.equal(resultView.content[0].text, '回放摘要')

  const liveResult = { isError: false, content: [{ type: 'text', text: '实时结果' }] }
  const liveView = weather.presentResult({}, liveResult)
  assert.equal(liveView.content[0].text, '实时结果')
})
