import test from 'node:test'
import assert from 'node:assert/strict'

const { applyWhu } = await import('../src/core.js')

function mockContext() {
  const ctx = {
    toolsRegistered: [],
    skillRegistered: null,
    settingsRegistration: null,
    effects: [],
    webRoute: null,
    webTap: null,
    get(name) {
      if (name !== 'webServer') return undefined
      return {
        register: route => {
          ctx.webRoute = route
          return () => {}
        },
        tapIndex: transform => {
          ctx.webTap = transform
          return () => {}
        },
      }
    },
    tools: {
      register(definition) {
        ctx.toolsRegistered.push(definition)
        return () => {}
      },
    },
    skills: {
      register(skill) {
        ctx.skillRegistered = skill
        return () => {}
      },
    },
    settings: {
      register(ns, schema, options) {
        ctx.settingsRegistration = { ns, schema, options }
        return {
          get() {
            return { floatingCardEnabled: true, floatingCardPosition: 'bottom-right' }
          },
          watch() { return () => {} },
          async update() {},
          async replace() {},
        }
      },
    },
    effect(effect) {
      const dispose = effect()
      ctx.effects.push(dispose)
      return dispose
    },
  }
  return ctx
}

test('applyWhu wires tools, skill, settings namespace, and web UI', () => {
  const ctx = mockContext()
  const result = applyWhu(ctx, {
    pythonCommand: 'python3',
    toolPrefix: 'whu_',
    uiPath: '/whu',
    uiEnabled: true,
    registerSkill: true,
    debug: false,
  }, { fake: 'settings-schema' })

  assert.equal(ctx.toolsRegistered.length, 14)
  assert.equal(ctx.skillRegistered.name, 'whu-lib')
  assert.deepEqual(ctx.settingsRegistration, {
    ns: 'whu',
    schema: { fake: 'settings-schema' },
    options: { applies: 'live' },
  })
  assert.equal(ctx.webRoute.path, '/whu')
  assert.equal(typeof ctx.webTap, 'function')
  assert.ok(result.backend)
  assert.equal(result.settingsScope.get().floatingCardEnabled, true)

  // 显式触发 fiber 清理，验证 disposer 链可执行。
  for (const dispose of ctx.effects.reverse()) {
    const value = dispose()
    if (value && typeof value.then === 'function') value.catch(() => {})
  }
})
