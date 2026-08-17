/**
 * 将 WHU MCP Server 的 14 个工具注册为 DSH 工具。
 *
 * 设计：
 * - 保持 MCP 工具的语义，但加上可配置前缀（默认 whu_），避免与其它插件冲突。
 * - 本插件捆绑本地 stdio MCP Server，session_id 固定为 "local" 并在插件内部
 *   自动补齐，因此 Agent 和用户都不需要理解 MCP 会话概念。
 * - 工具输出是规范 string；模型看到 render() 文本，UI 看到 generic 卡片。
 */

function textOf(value) {
  return typeof value === 'string' ? value : JSON.stringify(value ?? '', null, 2)
}

function blocksOf(value) {
  return [{ type: 'text', text: textOf(value) }]
}

function resultText(result) {
  if (!result) return ''
  if (typeof result === 'string') return result
  const content = Array.isArray(result.content) ? result.content : []
  return content
    .filter(block => block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

function objectSchema(properties, required = []) {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  }
}

const SESSION_TOOLS = new Set([
  'get_seats',
  'get_seat_map',
  'reserve_seat',
  'get_current_usage',
  'get_reservations',
  'cancel_reservation',
  'stop_usage',
  'query_schedule',
  'query_exam_schedule',
  'query_grades',
])

const TOOL_SPECS = [
  {
    mcpName: 'login_password',
    title: '武大统一身份认证 · 密码登录',
    description:
      '用武汉大学统一身份认证账号（学号+密码）登录，登录成功后自动获取图书馆和教务系统凭证。' +
      '后续查询课表、成绩、图书馆座位等工具会自动复用该登录态，无需再次登录。',
    parameters: objectSchema({
      student_id: { type: 'string', description: '学号，例如 2025302114221' },
      password: { type: 'string', description: 'CAS 统一身份认证密码' },
    }, ['student_id', 'password']),
    timeoutMs: 180000,
    hidden: false,
  },
  {
    mcpName: 'login_qr',
    title: '武大统一身份认证 · 获取二维码',
    description:
      '获取武汉大学 CAS 扫码登录二维码。二维码会以 ASCII 形式返回，请原样展示给用户，' +
      '用户使用智慧珞珈 APP 扫码后，再调用 whu_login_qr_poll 完成登录。',
    parameters: objectSchema({}),
    timeoutMs: 60000,
    hidden: false,
  },
  {
    mcpName: 'login_qr_image',
    title: '武大统一身份认证 · 二维码图片',
    description:
      '获取武汉大学 CAS 登录二维码的 PNG data URL。仅供 Web UI / 悬浮卡片以 <img> 显示；' +
      'Agent 对话中请优先使用 whu_login_qr 生成 ASCII 二维码。',
    parameters: objectSchema({}),
    timeoutMs: 60000,
    agentVisible: false,
  },
  {
    mcpName: 'login_qr_poll',
    title: '武大统一身份认证 · 等待扫码确认',
    description:
      '轮询武汉大学 CAS 扫码状态。必须在 whu_login_qr 之后调用。用户确认后自动完成登录并获取图书馆和教务凭证。',
    parameters: objectSchema({}),
    timeoutMs: 180000,
    hidden: false,
  },
  {
    mcpName: 'get_seats',
    title: '图书馆座位大盘',
    description:
      '查询武汉大学图书馆某分馆某天的座位空闲概览：楼层、区域、总座位数、空闲数和区域 ID。' +
      '当用户问“总馆明天有座位吗”或想比较不同分馆时调用。返回的 area_id 是下一步查询座位图和预约的前置输入。',
    parameters: objectSchema({
      date: { type: 'string', description: '查询日期，格式 YYYY-MM-DD' },
      library: { type: 'string', description: '分馆名称：总馆/信息分馆/工学分馆/医学分馆；缺省为总馆' },
    }, ['date']),
    timeoutMs: 60000,
  },
  {
    mcpName: 'get_seat_map',
    title: '区域座位图',
    description:
      '查询图书馆指定区域所有座位的实时空闲状态，按排返回座位号与空闲/占用标记。' +
      '用户已经通过 whu_get_seats 选定区域并想查看具体座位时调用。',
    parameters: objectSchema({
      date: { type: 'string', description: '查询日期，格式 YYYY-MM-DD' },
      area_id: { type: 'string', description: '区域 ID（19 位雪花 ID，来自 whu_get_seats 返回结果）' },
      begin_time: { type: 'string', description: '开始时间 HH:MM；缺省为 08:12' },
    }, ['date', 'area_id']),
    timeoutMs: 60000,
  },
  {
    mcpName: 'reserve_seat',
    title: '预约图书馆座位',
    description:
      '预约武汉大学图书馆座位。自动完成座位号到物理 ID 的映射；触发滑块验证码时自动破解并重试。' +
      '调用前应先通过 whu_get_seats 和 whu_get_seat_map 确认区域和座位号。',
    parameters: objectSchema({
      date: { type: 'string', description: '预约日期，格式 YYYY-MM-DD' },
      area_id: { type: 'string', description: '区域 ID（来自 whu_get_seats）' },
      seat_label: { type: 'string', description: '座位号（桌贴号，例如 005）' },
      begin_time: { type: 'string', description: '开始时间 HH:MM，例如 14:00' },
      end_time: { type: 'string', description: '结束时间 HH:MM，例如 18:00' },
    }, ['date', 'area_id', 'seat_label', 'begin_time', 'end_time']),
    timeoutMs: 120000,
  },
  {
    mcpName: 'get_current_usage',
    title: '当前使用中座位',
    description: '查询当前已签到入座的图书馆座位。用户问“我现在坐的哪个座位”或“帮我看看当前座位”时调用。',
    parameters: objectSchema({}),
    timeoutMs: 60000,
  },
  {
    mcpName: 'get_reservations',
    title: '我的预约记录',
    description: '查询用户的图书馆预约记录，包括当前使用中、今日预约和历史记录。用户想查看或取消预约时先调用本工具。',
    parameters: objectSchema({}),
    timeoutMs: 60000,
  },
  {
    mcpName: 'cancel_reservation',
    title: '取消预约',
    description:
      '取消一个尚未入座的图书馆座位预约。需要 reservation_id；如果用户没给，应先调用 whu_get_reservations 查询。每天最多取消 2 次。',
    parameters: objectSchema({
      reservation_id: { type: 'string', description: '预约单 ID（19 位雪花 ID，来自 whu_get_reservations）' },
    }, ['reservation_id']),
    timeoutMs: 60000,
  },
  {
    mcpName: 'stop_usage',
    title: '签退释放座位',
    description: '签退并释放当前正在使用的图书馆座位。该操作不可撤销，执行前应向用户确认。',
    parameters: objectSchema({}),
    timeoutMs: 60000,
  },
  {
    mcpName: 'query_schedule',
    title: '查询课表',
    description:
      '查询武汉大学教务系统课表。返回课程、周次、节次、时间、地点和教师信息。' +
      '用户问“我下周有课吗”或“明天有什么课”时调用。',
    parameters: objectSchema({
      year: { type: 'string', description: '学年，例如 2025 表示 2025-2026 学年；缺省为 2025' },
      semester: { type: 'string', description: '学期：1=第一学期，2=第二学期，3=第三学期；缺省为 3' },
    }),
    timeoutMs: 60000,
  },
  {
    mcpName: 'query_exam_schedule',
    title: '查询考试安排',
    description: '查询武汉大学教务系统期末考试安排，返回考试时间、地点和座位号。',
    parameters: objectSchema({
      year: { type: 'string', description: '学年，例如 2025 表示 2025-2026 学年；缺省为 2025' },
      semester: { type: 'string', description: '学期：1=第一学期，2=第二学期，3=第三学期；缺省为 1' },
    }),
    timeoutMs: 60000,
  },
  {
    mcpName: 'query_grades',
    title: '查询成绩与 GPA',
    description:
      '查询武汉大学教务系统成绩，自动计算加权 GPA、标记不及格科目。' +
      '用户问“我的平均成绩怎么样”或“某学期 GPA”时调用。',
    parameters: objectSchema({
      year: { type: 'string', description: '学年，例如 2025 表示 2025-2026 学年；缺省为 2025' },
      semester: { type: 'string', description: '学期：1=第一学期，2=第二学期，3=第三学期；缺省为 2' },
    }),
    timeoutMs: 60000,
  },
  {
    mcpName: 'get_weather',
    title: '武大（珞珈山）天气',
    description:
      '查询武汉大学（珞珈山）未来 3 小时降雨风险、未来 12 小时降雨持续时间和温度穿衣防晒建议。无需登录。',
    parameters: objectSchema({}),
    timeoutMs: 30000,
  },
]

function makeDefinition(spec, backend, prefix) {
  const toolName = `${prefix}${spec.mcpName}`
  const preparesSession = SESSION_TOOLS.has(spec.mcpName)

  const parameters = JSON.parse(JSON.stringify(spec.parameters))

  const prepareArgs = args => {
    const next = { ...(args ?? {}) }
    if (preparesSession) next.session_id = 'local'
    return next
  }

  return {
    name: toolName,
    description: spec.description,
    parameters,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => blocksOf(value),
      presentationMeta: (_args, value) => ({ preview: textOf(value).slice(0, 4000) }),
    },
    timeoutMs: spec.timeoutMs,
    execute: async (args, exec) => {
      const text = await backend.callTool(
        spec.mcpName,
        prepareArgs(args),
        spec.timeoutMs,
        exec?.signal,
      )
      return text
    },
    presentCall: args => ({
      card: 'generic',
      title: spec.title,
      rawInput: textOf(args),
      content: blocksOf(args),
    }),
    presentResult: (_args, result) => {
      // tool/result 持久化 content/error/meta；content 是回放可用的一等数据。
      // meta.preview 作为防御性回退，避免旧日志或缺省投影时卡片空白。
      const text = resultText(result)
        || (typeof result?.meta?.preview === 'string' ? result.meta.preview : '')
        || '(无返回内容)'
      return {
        card: 'generic',
        title: result?.isError ? `${spec.title} · 执行失败` : spec.title,
        content: blocksOf(text),
      }
    },
  }
}

export function registerWhuTools(ctx, backend, config = {}) {
  const prefix = config.toolPrefix ?? 'whu_'
  const disposers = []
  for (const spec of TOOL_SPECS) {
    // login_qr_image 是 Web UI 专用工具；不进入 Agent 工具目录，避免 base64 污染模型上下文。
    if (spec.agentVisible === false) continue
    disposers.push(ctx.tools.register(makeDefinition(spec, backend, prefix)))
  }
  return () => {
    for (const dispose of disposers.reverse()) {
      if (typeof dispose === 'function') dispose()
    }
  }
}

export function findToolSpecByDshName(name, prefix = 'whu_') {
  if (!name.startsWith(prefix)) return undefined
  return TOOL_SPECS.find(spec => `${prefix}${spec.mcpName}` === name)
}

export function prepareWhuCall(spec, args = {}) {
  const next = { ...args }
  if (SESSION_TOOLS.has(spec.mcpName)) next.session_id = 'local'
  return next
}

export async function invokeWhuTool(backend, name, args, config = {}) {
  const prefix = config.toolPrefix ?? 'whu_'
  const spec = findToolSpecByDshName(name, prefix)
  if (!spec) throw new Error(`Unknown WHU tool: ${name}`)
  return backend.callTool(spec.mcpName, prepareWhuCall(spec, args), spec.timeoutMs)
}

export { TOOL_SPECS, SESSION_TOOLS }
