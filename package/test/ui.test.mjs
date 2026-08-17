import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'

const { registerWhuUi } = await import('../src/ui.js')

class FakeBackend {
  async callTool(name, args) {
    return `fake:${name}:${JSON.stringify(args)}`
  }
  status() {
    return { transport: 'stdio', running: false, pid: null }
  }
}

function createContext() {
  let route
  let transform
  let routeDisposed = false
  let tapDisposed = false
  return {
    routeRef: () => route,
    transformRef: () => transform,
    disposed: () => ({ routeDisposed, tapDisposed }),
    ctx: {
      get(name) {
        if (name !== 'webServer') return undefined
        return {
          register(value) {
            route = value
            return () => { routeDisposed = true }
          },
          tapIndex(value) {
            transform = value
            return () => { tapDisposed = true }
          },
        }
      },
    },
  }
}

function request(url, method = 'GET', body = '') {
  const req = Readable.from([Buffer.from(body)])
  req.method = method
  req.url = url
  return req
}

function response() {
  const res = {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers) { this.status = status; this.headers = headers },
    end(body) { this.body = body },
  }
  return res
}

function settingsScope(value) {
  return { get() { return value } }
}

test('registers /whu route, tapIndex, and disposer chain', () => {
  const harness = createContext()
  const backend = new FakeBackend()
  const dispose = registerWhuUi(
    harness.ctx,
    backend,
    { uiPath: '/whu', toolPrefix: 'whu_' },
    settingsScope({ floatingCardEnabled: true, floatingCardPosition: 'bottom-right' }),
  )
  assert.equal(harness.routeRef().kind, 'prefix')
  assert.equal(harness.routeRef().path, '/whu')
  assert.equal(typeof harness.transformRef(), 'function')
  dispose()
  assert.deepEqual(harness.disposed(), { routeDisposed: true, tapDisposed: true })
})

test('serves dashboard and settings-aware /api/config', async () => {
  const harness = createContext()
  const backend = new FakeBackend()
  registerWhuUi(
    harness.ctx,
    backend,
    { uiPath: '/whu', toolPrefix: 'whu_' },
    settingsScope({ floatingCardEnabled: false, floatingCardPosition: 'bottom-left' }),
  )

  const page = response()
  await harness.routeRef().handler(request('/whu'), page)
  assert.equal(page.status, 200)
  assert.match(page.headers['content-type'], /text\/html/)

  const config = response()
  await harness.routeRef().handler(request('/whu/api/config'), config)
  assert.equal(config.status, 200)
  assert.deepEqual(JSON.parse(config.body), {
    floatingCardEnabled: false,
    floatingCardPosition: 'bottom-left',
    basePath: '/whu',
    toolPrefix: 'whu_',
    backendRunning: false,
  })
})

test('tapIndex injects floating-card assets once', () => {
  const harness = createContext()
  registerWhuUi(
    harness.ctx,
    new FakeBackend(),
    { uiPath: '/whu', toolPrefix: 'whu_' },
  )
  const once = harness.transformRef()('<html><head></head><body></body></html>')
  assert.match(once, /data-whu-floating-card/)
  assert.match(once, /whu-floating-card-root/)
  assert.match(once, /WHU_BASE = "\/whu"/)
  assert.equal(harness.transformRef()(once), once)
})

test('/whu/api/call executes tools and returns text', async () => {
  const harness = createContext()
  const backend = new FakeBackend()
  registerWhuUi(harness.ctx, backend, { uiPath: '/whu', toolPrefix: 'whu_' })
  const res = response()
  await harness.routeRef().handler(
    request('/whu/api/call', 'POST', JSON.stringify({ name: 'whu_get_seats', args: { date: '2026-08-17' } })),
    res,
  )
  assert.equal(res.status, 200)
  assert.equal(res.body, 'fake:get_seats:{"date":"2026-08-17","session_id":"local"}')
})

test('rejects unknown tools with HTTP 500', async () => {
  const harness = createContext()
  const backend = new FakeBackend()
  registerWhuUi(harness.ctx, backend, { uiPath: '/whu', toolPrefix: 'whu_' })
  const res = response()
  await harness.routeRef().handler(
    request('/whu/api/call', 'POST', JSON.stringify({ name: 'nope' })),
    res,
  )
  assert.equal(res.status, 500)
  assert.match(res.body, /Unknown WHU tool/)
})
