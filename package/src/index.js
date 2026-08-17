import Schema from '@deepseek-ai/schemastery'
import { applyWhu } from './core.js'

export const name = 'whu'

export const inject = ['tools', 'skills', 'settings']

export const Config = Schema.object({
  pythonCommand: Schema.string().default('python3'),
  toolPrefix: Schema.string().default('whu_'),
  uiPath: Schema.string().default('/whu'),
  uiEnabled: Schema.boolean().default(true),
  registerSkill: Schema.boolean().default(true),
  skillName: Schema.string().default('whu-lib'),
  defaultTimeoutMs: Schema.number().default(120000),
  debug: Schema.boolean().default(false),
})

// 用户级设置：DSH 设置页会自动渲染这个 namespace。
// floatingCardEnabled 即“卡片开关”，floatingCardPosition 控制悬浮位置。
export const SettingsConfig = Schema.object({
  floatingCardEnabled: Schema.boolean().default(true),
  floatingCardPosition: Schema.union(['bottom-right', 'bottom-left']).default('bottom-right'),
})

/**
 * WHU DSH 插件入口。
 *
 * 一个插件完成四件事：
 * 1. ctx.tools     — 注册 14 个 whu_* 工具，Agent 可规划、调用和查询；
 * 2. ctx.skills    — 把随包 SKILL.md 注册为 runtime skill，安装即生效；
 * 3. ctx.settings  — 注册 whu namespace：同页悬浮卡片开关与位置；
 * 4. ctx.webServer（可选）— /whu 独立页 + tapIndex 同页悬浮卡片。
 *
 * 后端是随包分发的 python/server.py（原 mcp_http 项目，stdio 传输）。
 * 工具调用通过 Node 内置模块实现的轻量 MCP stdio JSON-RPC 客户端完成。
 */
export function apply(ctx, config) {
  return applyWhu(ctx, config ?? {}, SettingsConfig)
}
