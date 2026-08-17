import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))
const SKILL_PATH = path.resolve(MODULE_DIR, '..', 'assets', 'SKILL.md')

function parseSkillMarkdown(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(markdown)
  const frontmatter = match ? match[1] : ''
  const content = (match ? match[2] : markdown).trim()
  const meta = {}
  for (const line of frontmatter.split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (pair) meta[pair[1]] = pair[2].trim().replace(/^["']|["']$/g, '')
  }
  return { meta, content }
}

/**
 * 将 assets/SKILL.md 作为 runtime skill 注册进 ctx.skills。
 * skill 随插件安装，不需要用户再手工复制到 ~/.dsh/skills。
 */
export function registerWhuSkill(ctx, config = {}) {
  if (config.registerSkill === false) return () => {}
  if (!ctx.skills) return () => {}

  const { meta, content } = parseSkillMarkdown(fs.readFileSync(SKILL_PATH, 'utf8'))
  const name = config.skillName || meta.name || 'whu-lib'
  const toolPrefix = config.toolPrefix ?? 'whu_'
  const renderedContent = toolPrefix === 'whu_' ? content : content.replaceAll('whu_', toolPrefix)

  const skill = {
    name,
    description: meta.description || '武汉大学校园服务：图书馆座位、课表、成绩、考试、天气。',
    // SkillDefinition 继承 SkillSummary，source 是必填字段；
    // runtime skill 的固定来源为 'runtime'，否则加载时校验失败。
    source: 'runtime',
    content: renderedContent,
    invocation: {
      modelInvocable: true,
      userInvocable: true,
    },
  }
  if (meta.whenToUse) skill.whenToUse = meta.whenToUse
  return ctx.skills.register(skill)
}
