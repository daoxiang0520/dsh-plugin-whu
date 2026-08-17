import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { invokeWhuTool, TOOL_SPECS } from './tools.js'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))
const UI_HTML_PATH = path.resolve(MODULE_DIR, '..', 'assets', 'ui', 'index.html')
const FLOATING_CSS_PATH = path.resolve(MODULE_DIR, '..', 'assets', 'ui', 'floating-card.css')
const FLOATING_JS_PATH = path.resolve(MODULE_DIR, '..', 'assets', 'ui', 'floating-card.js')
const MAX_BODY_BYTES = 1024 * 1024

function send(res, status, body, contentType = 'application/json; charset=utf-8') {
  if (res.headersSent) return
  res.writeHead(status, { 'content-type': contentType })
  res.end(body)
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw new Error('request body too large')
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/**
 * 注册 WHU Web UI：
 *   - 独立页：GET /whu（完整控制台）
 *   - 同页悬浮卡片：通过 webServer.tapIndex 注入到 DSH 每个页面
 *   - JSON API：/whu/api/health|tools|config|call
 *
 * 悬浮卡片是否显示、显示在哪个角，由 DSH 设置页中的 "whu" namespace 控制；
 * 卡片前端每 5 秒读取一次 /api/config，因此设置开关可以热生效。
 *
 * 依赖 ctx.webServer（可选服务）。在 headless/CLI profile 中该服务不存在，
 * 插件自动跳过 UI，只保留 Agent 工具和 Skill。
 */
export function registerWhuUi(ctx, backend, config = {}, settingsScope) {
  const webServer = ctx.get?.('webServer')
  if (!webServer || config.uiEnabled === false) return () => {}

  const base = config.uiPath || '/whu'
  if (!base.startsWith('/') || base.endsWith('/')) {
    throw new Error(`Invalid uiPath: ${base}. It must start with "/" and must not end with "/".`)
  }

  const prefix = config.toolPrefix ?? 'whu_'
  let dashboardHtml = null
  let floatingCardInjection = null

  function currentUiSettings() {
    try {
      return settingsScope?.get?.() ?? {
        floatingCardEnabled: true,
        floatingCardPosition: 'bottom-right',
      }
    } catch {
      return { floatingCardEnabled: true, floatingCardPosition: 'bottom-right' }
    }
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const pathname = url.pathname

      if (pathname === `${base}/api/health` && req.method === 'GET') {
        return send(res, 200, JSON.stringify(backend.status()))
      }

      if (pathname === `${base}/api/config` && req.method === 'GET') {
        return send(res, 200, JSON.stringify({
          ...currentUiSettings(),
          basePath: base,
          toolPrefix: prefix,
          backendRunning: backend.status().running,
        }))
      }

      if (pathname === `${base}/api/tools` && req.method === 'GET') {
        const tools = TOOL_SPECS.map(spec => ({
          name: `${prefix}${spec.mcpName}`,
          title: spec.title,
          description: spec.description,
          parameters: spec.parameters,
        }))
        return send(res, 200, JSON.stringify(tools))
      }

      if (pathname === `${base}/api/call` && req.method === 'POST') {
        const body = await readJsonBody(req)
        if (typeof body.name !== 'string' || !body.name) {
          return send(res, 400, JSON.stringify({ error: 'body.name is required' }))
        }
        const text = await invokeWhuTool(backend, body.name, body.args ?? {}, config)
        return send(res, 200, text, 'text/plain; charset=utf-8')
      }

      if (pathname === base || pathname.startsWith(`${base}/`) || pathname === `${base}/index.html`) {
        dashboardHtml ??= fs
          .readFileSync(UI_HTML_PATH, 'utf8')
          .replace('"__WHU_BASE__"', JSON.stringify(base))
          .replaceAll('whu_', prefix)
        return send(res, 200, dashboardHtml, 'text/html; charset=utf-8')
      }

      return send(res, 404, 'Not Found', 'text/plain; charset=utf-8')
    } catch (error) {
      return send(res, 500, JSON.stringify({ error: error.message || String(error) }))
    }
  }

  const disposeRoute = webServer.register({ kind: 'prefix', path: base, handler })

  // 悬浮卡片注入：只做纯 HTML 变换，卡片可见性由前端轮询 /api/config。
  const floatingCss = fs.readFileSync(FLOATING_CSS_PATH, 'utf8')
  const floatingJs = fs
    .readFileSync(FLOATING_JS_PATH, 'utf8')
    .replace('"__WHU_BASE__"', JSON.stringify(base))
  const injection = `\n<style data-whu-floating-card>${floatingCss}</style>\n<script data-whu-floating-card>${floatingJs}</script>`
  floatingCardInjection = injection

  const disposeTap = webServer.tapIndex(html => {
    if (html.includes('data-whu-floating-card')) return html
    if (html.includes('</body>')) return html.replace('</body>', `${floatingCardInjection}\n</body>`)
    if (html.includes('</head>')) return html.replace('</head>', `${floatingCardInjection}\n</head>`)
    return html + floatingCardInjection
  })

  return () => {
    disposeTap()
    disposeRoute()
  }
}
