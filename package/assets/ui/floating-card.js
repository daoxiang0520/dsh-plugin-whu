(function () {
  'use strict'
  if (document.getElementById('whu-floating-card-root')) return
  const WHU_BASE = "__WHU_BASE__"
  const STORAGE_KEY = 'whu-floating-card'
  let busy = false
  let lastPosition = ''

  const root = document.createElement('div')
  root.id = 'whu-floating-card-root'
  root.innerHTML = [
    '<button class="whu-fc-fab" id="whu-fc-fab" title="武汉大学校园助手">🏫</button>',
    '<section class="whu-fc-panel whu-fc-collapsed" id="whu-fc-panel" aria-label="武汉大学校园助手">',
    '  <header class="whu-fc-header" id="whu-fc-header">',
    '    <span class="whu-fc-dot" id="whu-fc-dot"></span>',
    '    <span class="whu-fc-title">WHU 校园助手</span>',
    '    <a class="whu-fc-link" href="' + WHU_BASE + '/" target="_blank">完整页</a>',
    '    <button class="whu-fc-icon-btn" id="whu-fc-min" title="收起">—</button>',
    '  </header>',
    '  <div class="whu-fc-body">',
    '    <div class="whu-fc-row">',
    '      <div><label>学号</label><input id="whu-fc-sid" placeholder="2025302114221"></div>',
    '      <div><label>密码</label><input id="whu-fc-pwd" type="password" placeholder="CAS 密码"></div>',
    '    </div>',
    '    <div class="whu-fc-row">',
    '      <button class="whu-fc-btn" id="whu-fc-login">🔑 登录</button>',
    '      <button class="whu-fc-btn ghost" id="whu-fc-qr">📱 二维码</button>',
    '    </div>',
    '    <button class="whu-fc-btn ghost" id="whu-fc-qr-poll">✅ 已扫码，完成登录</button>',
    '    <div class="whu-fc-quick">',
    '      <button class="whu-fc-btn" id="whu-fc-weather">🌤️ 天气</button>',
    '      <button class="whu-fc-btn" id="whu-fc-usage">🪑 当前座位</button>',
    '      <button class="whu-fc-btn" id="whu-fc-reservations">📋 预约记录</button>',
    '      <button class="whu-fc-btn" id="whu-fc-schedule">📅 课表</button>',
    '    </div>',
    '    <div class="whu-fc-row">',
    '      <div><label>分馆</label><select id="whu-fc-library"><option>总馆</option><option>信息分馆</option><option>工学分馆</option><option>医学分馆</option></select></div>',
    '      <div><label>日期</label><input id="whu-fc-date" type="date"></div>',
    '    </div>',
    '    <button class="whu-fc-btn" id="whu-fc-seats">🪑 查询座位大盘</button>',
    '    <div id="whu-fc-qr-box" style="display:none; text-align:center;">',
    '      <img id="whu-fc-qr-img" alt="武大 CAS 登录二维码" style="max-width:220px; width:100%; border-radius:10px; border:1px solid var(--whu-fc-border);">',
    '      <div class="whu-fc-muted">请使用智慧珞珈 APP 扫码，然后点击“已扫码，完成登录”。</div>',
    '    </div>',
    '    <pre class="whu-fc-result" id="whu-fc-result">尚未执行任何工具。</pre>',
    '    <span class="whu-fc-muted">卡片开关与位置在 DSH 设置页 “WHU” 中修改。</span>',
    '  </div>',
    '</section>',
  ].join('')
  document.body.appendChild(root)

  const $ = id => root.querySelector(id)
  const fab = $('#whu-fc-fab')
  const panel = $('#whu-fc-panel')
  const header = $('#whu-fc-header')
  const dot = $('#whu-fc-dot')
  const result = $('#whu-fc-result')

  function today() {
    const d = new Date()
    const p = n => String(n).padStart(2, '0')
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
  }
  $('#whu-fc-date').value = today()

  function saveState(partial) {
    try {
      const current = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...current, ...partial }))
    } catch {}
  }

  function loadState() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') } catch { return {} }
  }

  function setBusy(value) {
    busy = value
    root.querySelectorAll('button').forEach(button => { button.disabled = value })
  }

  function showError(error) {
    $('#whu-fc-qr-box').style.display = 'none'
    result.textContent = '❌ ' + (error && error.message ? error.message : String(error))
  }

  function showText(text) {
    if (typeof text === 'string' && text.startsWith('data:image/')) {
      $('#whu-fc-qr-img').src = text
      $('#whu-fc-qr-box').style.display = 'block'
      result.textContent = '二维码图片已生成，请使用智慧珞珈 APP 扫码。'
      return
    }
    $('#whu-fc-qr-box').style.display = 'none'
    result.textContent = text
  }

  async function api(pathname, options = {}) {
    const response = await fetch(WHU_BASE + pathname, {
      headers: { 'content-type': 'application/json' },
      ...options,
    })
    const text = await response.text()
    if (!response.ok) throw new Error(text || 'HTTP ' + response.status)
    return text
  }

  async function call(name, args = {}) {
    if (busy) return
    setBusy(true)
    showText('⏳ 正在调用 ' + name + ' ...')
    try {
      showText(await api('/api/call', { method: 'POST', body: JSON.stringify({ name, args }) }))
    } catch (error) {
      showError(error)
    } finally {
      setBusy(false)
    }
  }

  function applyPosition(position) {
    const custom = loadState().custom
    if (custom && position === lastPosition) {
      root.style.left = custom.x + 'px'
      root.style.top = custom.y + 'px'
      root.style.right = 'auto'
      root.style.bottom = 'auto'
      root.classList.remove('whu-fc-bottom-right', 'whu-fc-bottom-left')
      return
    }
    root.style.left = ''
    root.style.top = ''
    root.style.right = ''
    root.style.bottom = ''
    root.classList.remove('whu-fc-bottom-right', 'whu-fc-bottom-left')
    root.classList.add(position === 'bottom-left' ? 'whu-fc-bottom-left' : 'whu-fc-bottom-right')
  }

  async function refreshConfig() {
    try {
      const config = JSON.parse(await api('/api/config'))
      root.classList.toggle('whu-fc-hidden', !config.floatingCardEnabled)
      if (config.floatingCardPosition !== lastPosition) {
        lastPosition = config.floatingCardPosition || 'bottom-right'
        applyPosition(lastPosition)
      }
      dot.classList.toggle('on', Boolean(config.backendRunning))
      dot.title = config.backendRunning ? 'MCP 后端运行中' : 'MCP 后端将在首次调用时启动'
      return config
    } catch {
      root.classList.remove('whu-fc-hidden')
      return null
    }
  }

  // 拖拽悬浮卡片。
  let dragging = false
  let dragStart = null
  let rectStart = null
  header.addEventListener('pointerdown', event => {
    if (event.target.closest('a,button')) return
    dragging = true
    dragStart = { x: event.clientX, y: event.clientY }
    rectStart = root.getBoundingClientRect()
    header.setPointerCapture(event.pointerId)
    event.preventDefault()
  })
  header.addEventListener('pointermove', event => {
    if (!dragging) return
    const x = Math.max(8, Math.min(window.innerWidth - 64, rectStart.left + event.clientX - dragStart.x))
    const y = Math.max(8, Math.min(window.innerHeight - 64, rectStart.top + event.clientY - dragStart.y))
    root.style.left = x + 'px'
    root.style.top = y + 'px'
    root.style.right = 'auto'
    root.style.bottom = 'auto'
    root.classList.remove('whu-fc-bottom-right', 'whu-fc-bottom-left')
  })
  header.addEventListener('pointerup', event => {
    if (!dragging) return
    dragging = false
    saveState({ custom: { x: parseInt(root.style.left), y: parseInt(root.style.top) } })
  })

  fab.addEventListener('click', () => {
    panel.classList.toggle('whu-fc-collapsed')
    saveState({ collapsed: panel.classList.contains('whu-fc-collapsed') })
  })
  $('#whu-fc-min').addEventListener('click', () => {
    panel.classList.add('whu-fc-collapsed')
    saveState({ collapsed: true })
  })
  $('#whu-fc-login').addEventListener('click', () => call('whu_login_password', {
    student_id: $('#whu-fc-sid').value.trim(),
    password: $('#whu-fc-pwd').value,
  }))
  $('#whu-fc-qr').addEventListener('click', () => call('whu_login_qr_image'))
  $('#whu-fc-qr-poll').addEventListener('click', () => call('whu_login_qr_poll'))
  $('#whu-fc-weather').addEventListener('click', () => call('whu_get_weather'))
  $('#whu-fc-usage').addEventListener('click', () => call('whu_get_current_usage'))
  $('#whu-fc-reservations').addEventListener('click', () => call('whu_get_reservations'))
  $('#whu-fc-schedule').addEventListener('click', () => call('whu_query_schedule', { year: '2025', semester: '3' }))
  $('#whu-fc-seats').addEventListener('click', () => call('whu_get_seats', {
    date: $('#whu-fc-date').value,
    library: $('#whu-fc-library').value,
  }))

  if (!loadState().collapsed) panel.classList.remove('whu-fc-collapsed')
  refreshConfig()
  setInterval(refreshConfig, 5000)
})()
