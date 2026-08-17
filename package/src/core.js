import { WhuMcpBackend } from './backend.js'
import { registerWhuSkill } from './skill.js'
import { registerWhuTools } from './tools.js'
import { registerWhuUi } from './ui.js'

/**
 * 插件实际装载逻辑（不依赖 Schemastery，便于直接测试）。
 * settingsSchema 由 index.js 使用 Schemastery 构造后传入。
 */
export function applyWhu(ctx, config = {}, settingsSchema) {
  if (config.debug) process.env.DSH_WHU_DEBUG = '1'

  const toolPrefix = config.toolPrefix ?? 'whu_'
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(toolPrefix)) {
    throw new Error(`Invalid toolPrefix: ${toolPrefix}. It must start with a letter and contain only letters, digits, and underscores.`)
  }

  const backend = new WhuMcpBackend(config)

  // 先注册 backend，保证它最后被 dispose。
  ctx.effect(() => () => backend.dispose())

  // ctx.tools.register / ctx.skills.register / ctx.settings.register
  // 都是 Cordis fiber 效应，卸载时自动撤销。
  registerWhuSkill(ctx, config)
  registerWhuTools(ctx, backend, config)

  const settingsScope = ctx.settings.register('whu', settingsSchema, { applies: 'live' })

  // ctx.webServer 是普通服务，route/tapIndex disposer 需要显式挂到 fiber。
  const disposeUi = registerWhuUi(ctx, backend, config, settingsScope)
  ctx.effect(() => disposeUi)

  if (config.debug) {
    console.log(`[whu] plugin loaded: python=${config.pythonCommand}, session=${backend.sessionFile}`)
  }

  return { backend, settingsScope }
}
