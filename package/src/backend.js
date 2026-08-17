import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))
const PACKAGE_ROOT = path.resolve(MODULE_DIR, '..')
const BUNDLED_PYTHON_DIR = path.join(PACKAGE_ROOT, 'python')
const SERVER_PATH = process.env.DSH_WHU_SERVER_PATH || path.join(BUNDLED_PYTHON_DIR, 'server.py')
const PYTHON_DIR = process.env.DSH_WHU_SERVER_PATH
  ? path.dirname(SERVER_PATH)
  : BUNDLED_PYTHON_DIR
const MCP_PROTOCOL_VERSION = '2024-11-05'

function abortError(message = 'WHU MCP call was aborted') {
  const error = new Error(message)
  error.name = 'AbortError'
  return error
}

function extractTextFromMCPResult(result) {
  const content = Array.isArray(result?.content) ? result.content : []
  const textBlocks = content
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
  if (textBlocks.length > 0) return textBlocks.join('\n')
  if (result?.structuredContent !== undefined && result?.structuredContent !== null) {
    return JSON.stringify(result.structuredContent, null, 2)
  }
  if (typeof result === 'string') return result
  return JSON.stringify(result ?? {}, null, 2)
}

/**
 * 一个最小可用的 MCP stdio 客户端，只依赖 Node 内置模块。
 *
 * 它启动随插件分发的 python/server.py --transport stdio，
 * 通过换行分隔的 JSON-RPC 与 MCP Server 通信。凭证由 Python 侧
 * FileStore 写入 WHU_SESSION_FILE（默认为 $DSH_HOME/whu/session.json），
 * 因此同一用户后续所有 DSH 工具调用共享一份登录态。
 */
export class WhuMcpBackend {
  constructor(config = {}) {
    this.config = config
    this.pythonCommand = config.pythonCommand || 'python3'
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 120000
    this.child = null
    this.readline = null
    this.nextRequestId = 1
    this.pending = new Map()
    this.startingPromise = null
    this.stopRequested = false
    this.sessionFile = this.resolveSessionFile()
  }

  resolveSessionFile() {
    const candidates = [
      process.env.DSH_HOME ? path.join(process.env.DSH_HOME, 'whu') : null,
      path.join(os.homedir(), '.dsh', 'whu'),
      path.join(os.tmpdir(), 'dsh-whu'),
    ]
    for (const dir of candidates) {
      if (!dir) continue
      try {
        fs.mkdirSync(dir, { recursive: true })
        return path.join(dir, 'session.json')
      } catch {
        // try the next candidate
      }
    }
    return path.join(os.tmpdir(), 'dsh-whu-session.json')
  }

  status() {
    const running = Boolean(
      this.child
      && this.child.exitCode === null
      && this.child.signalCode === null
      && this.child.stdin
      && this.child.stdin.writable,
    )
    return {
      transport: 'stdio',
      serverPath: SERVER_PATH,
      pythonCommand: this.pythonCommand,
      sessionFile: this.sessionFile,
      running,
      pid: running ? this.child.pid : null,
    }
  }

  async ensureStarted() {
    if (this.stopRequested) throw new Error('WHU MCP backend is disposed')
    if (this.status().running) return this.child
    if (!this.startingPromise) {
      this.startingPromise = this.start().finally(() => {
        this.startingPromise = null
      })
    }
    return this.startingPromise
  }

  async start() {
    const env = {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUNBUFFERED: '1',
      WHU_SESSION_FILE: this.sessionFile,
    }

    const child = spawn(
      this.pythonCommand,
      ['-X', 'utf8', SERVER_PATH, '--transport', 'stdio'],
      { cwd: PYTHON_DIR, env, stdio: ['pipe', 'pipe', 'pipe'] },
    )
    this.child = child

    child.stderr.on('data', chunk => {
      if (process.env.DSH_WHU_DEBUG) {
        const text = String(chunk)
        process.stderr.write(text.startsWith('[whu-mcp]') ? text : `[whu-mcp] ${text}`)
      }
    })

    child.on('error', error => {
      this.rejectAllPending(error)
    })

    child.on('exit', (code, signal) => {
      this.readline?.close()
      this.readline = null
      this.rejectAllPending(
        new Error(`WHU MCP server exited (code=${code}, signal=${signal}). Please install python requirements and try again.`),
      )
      this.child = null
    })

    this.readline = createInterface({
      input: child.stdout,
      crlfDelay: Infinity,
      terminal: false,
    })
    this.readline.on('line', line => this.handleLine(line))

    if (!child.pid) {
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve)
        child.once('error', reject)
      })
    }

    await this.request(
      'initialize',
      {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'dsh-plugin-whu', version: '0.1.0' },
      },
      15000,
    )
    this.notify('notifications/initialized')
    return child
  }

  handleLine(line) {
    const text = line.trim()
    if (!text) return
    let message
    try {
      message = JSON.parse(text)
    } catch {
      return
    }
    if (!message || message.id === undefined) return
    const pending = this.pending.get(message.id)
    if (!pending) return
    this.pending.delete(message.id)
    if (pending.timer) clearTimeout(pending.timer)
    if (message.error) {
      pending.reject(new Error(message.error.message || JSON.stringify(message.error)))
    } else {
      pending.resolve(message.result)
    }
  }

  send(message) {
    const child = this.child
    if (!child || !child.stdin || !child.stdin.writable) {
      throw new Error('WHU MCP server is not running')
    }
    child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  notify(method, params = {}) {
    this.send({ jsonrpc: '2.0', method, params })
  }

  request(method, params = {}, timeoutMs = this.defaultTimeoutMs, signal) {
    return new Promise((resolve, reject) => {
      const id = this.nextRequestId++
      const entry = { resolve, reject, timer: null, settled: false }
      const settle = (fn, value) => {
        if (entry.settled) return
        entry.settled = true
        this.pending.delete(id)
        if (entry.timer) clearTimeout(entry.timer)
        fn(value)
      }

      if (signal?.aborted) {
        reject(abortError())
        return
      }
      const onAbort = () => settle(reject, abortError())
      if (signal) signal.addEventListener('abort', onAbort, { once: true })

      entry.timer = setTimeout(() => {
        settle(reject, new Error(`WHU MCP request timed out after ${timeoutMs}ms: ${method}`))
      }, timeoutMs)

      this.pending.set(id, entry)
      try {
        this.send({ jsonrpc: '2.0', id, method, params })
      } catch (error) {
        settle(reject, error)
      }
    })
  }

  rejectAllPending(error) {
    for (const [id, entry] of this.pending.entries()) {
      this.pending.delete(id)
      if (entry.timer) clearTimeout(entry.timer)
      if (!entry.settled) {
        entry.settled = true
        entry.reject(error)
      }
    }
  }

  async listTools() {
    await this.ensureStarted()
    const result = await this.request('tools/list', {}, 20000)
    return Array.isArray(result?.tools) ? result.tools : []
  }

  async callTool(name, arguments_ = {}, timeoutMs = this.defaultTimeoutMs, signal) {
    await this.ensureStarted()
    const result = await this.request(
      'tools/call',
      { name, arguments: arguments_ },
      timeoutMs,
      signal,
    )
    const text = extractTextFromMCPResult(result)
    if (result?.isError) {
      throw new Error(text || `WHU MCP tool "${name}" returned an error`)
    }
    return text
  }

  async dispose() {
    this.stopRequested = true
    const child = this.child
    this.child = null
    if (this.readline) {
      this.readline.close()
      this.readline = null
    }
    this.rejectAllPending(new Error('WHU MCP backend disposed'))
    if (child && child.exitCode === null) {
      child.kill('SIGTERM')
      setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL')
      }, 1500).unref?.()
    }
  }
}
