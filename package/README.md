# dsh-plugin-whu

把 LuojiaAgent 项目中的 WHU MCP Server 做成一个可安装的 DeepSeek Harness（DSH）插件。

插件安装后同时提供四种能力：

1. **Agent 工具**：注册 `whu_login_password`、`whu_get_seats`、`whu_query_grades` 等 14 个工具，Agent 可以规划、调用和查询。
2. **Skill**：`assets/SKILL.md` 随包注册为 runtime skill（`whu-lib`），安装即生效，不需要用户手工复制。
3. **同页悬浮卡片 + 独立 UI**：Web profile 启动时，通过 `ctx.webServer.tapIndex` 向 DSH 页面注入悬浮卡片；同时保留 `/whu` 完整控制台。Agent 聊天内的工具卡片则由 DSH 通用工具卡片自动展示。

## 目录

- `src/index.js`：插件入口，导出 `Config` 与 `SettingsConfig`
- `src/core.js`：实际装载逻辑：tools + skill + settings + UI + backend 生命周期
- `src/backend.js`：最小 MCP stdio 客户端（仅 Node 内置模块）
- `src/tools.js`：14 个 WHU 工具定义与 DSH 注册
- `src/skill.js`：读取并注册 `assets/SKILL.md`
- `src/ui.js`：`/whu` 独立 Web UI、JSON API 和悬浮卡片注入
- `assets/SKILL.md`：面向 Agent 的武大领域知识
- `assets/ui/index.html`：独立控制台页面
- `assets/ui/floating-card.js` / `floating-card.css`：注入 DSH 页面的同页悬浮卡片
- `python/server.py`：原 `mcp_http/server.py` 的 stdio 版本
- `python/lib/`：CAS 登录、图书馆 HMAC、教务、天气、验证码等 Python 依赖模块

## 安装

### 1. 安装 Python 依赖

插件捆绑 Python MCP Server，需要先安装其依赖：

```bash
cd dsh-plugin-whu/python
python3 -m pip install -r requirements.txt
python3 -m playwright install chromium
# Linux/WSL 服务器还需要：
python3 -m playwright install-deps chromium
```

### 2. 安装插件到 DSH profile

```bash
dsh plugin --profile demo add /absolute/path/to/dsh-plugin-whu
dsh --profile demo --dump-config   # 确认出现 "# == dsh-plugin-whu" 层
dsh --profile demo                 # 启动
```

从 GitHub 安装（需要构建权限）时，参考 DSH 文档的 `allowBuilds` 配置。本插件入口是纯 ESM JavaScript，不需要编译，所以最省事的方式是直接 `add` 本地目录或 tarball。

### 3. 打开独立 UI

Web profile 启动后访问：

```text
http://127.0.0.1:<dsh端口>/whu
```

如果端口未知，可在 DSH Web UI 启动日志中找 `http://127.0.0.1:...`，再拼接 `/whu`。

## 配置

`cordis.patch.yml` 已提供默认值。用户可以在 profile 自己的 `cordis.patch.yml` 中覆盖同一行：

```yaml
- id: whu
  name: dsh-plugin-whu
  config:
    pythonCommand: python3      # Windows 改成 python
    toolPrefix: whu_            # Agent 工具名前缀
    uiPath: /whu                # 独立 UI 路径
    uiEnabled: true
    registerSkill: true
    defaultTimeoutMs: 120000
    debug: false
```

| 字段 | 默认值 | 说明 |
|---|---|---|
| `pythonCommand` | `python3` | 启动 `python/server.py` 的解释器 |
| `toolPrefix` | `whu_` | DSH 工具名前缀；Skill 内容会在注册时自动替换为相同前缀 |
| `uiPath` | `/whu` | 独立 UI 路由前缀 |
| `uiEnabled` | `true` | 存在 `ctx.webServer` 时注册 UI |
| `registerSkill` | `true` | 是否注册 runtime skill |
| `skillName` | `whu-lib` | skill 注册名（kebab-case）；若与本地 skill 冲突可改名 |
| `defaultTimeoutMs` | `120000` | MCP 调用默认超时 |
| `debug` | `false` | 转发 Python stderr 日志 |

## 工具清单

| DSH 工具 | MCP 原工具 | 说明 |
|---|---|---|
| `whu_login_password` | `login_password` | 学号+密码登录，自动收割凭证 |
| `whu_login_qr` | `login_qr` | Agent 对话用：生成 ASCII 二维码 |
| `whu_login_qr_poll` | `login_qr_poll` | 轮询扫码完成登录 |
| `whu_get_seats` | `get_seats` | 分馆座位大盘 |
| `whu_get_seat_map` | `get_seat_map` | 区域座位图 |
| `whu_reserve_seat` | `reserve_seat` | 预约座位，自动破解验证码 |
| `whu_get_current_usage` | `get_current_usage` | 当前使用中座位 |
| `whu_get_reservations` | `get_reservations` | 预约记录 |
| `whu_cancel_reservation` | `cancel_reservation` | 取消预约 |
| `whu_stop_usage` | `stop_usage` | 签退释放 |
| `whu_query_schedule` | `query_schedule` | 课表 |
| `whu_query_exam_schedule` | `query_exam_schedule` | 考试安排 |
| `whu_query_grades` | `query_grades` | 成绩 + GPA |
| `whu_get_weather` | `get_weather` | 珞珈山天气，免登录 |

`whu_login_qr_image` 是 **Web UI 专用工具**（对应 MCP `login_qr_image`），返回 PNG data URL，只注册给 `/whu` 页面和悬浮卡片使用，不进入 Agent 工具目录，避免 base64 图片污染模型上下文。Agent 对话中扫码仍使用 `whu_login_qr` 的 ASCII 二维码。

与直接使用 MCP Server 的差异：DSH 侧工具隐藏了 `session_id`。本地 stdio 后端固定使用 `local` 会话，并由插件自动补齐。

## 架构

```text
DeepSeek Harness
  ├── ctx.tools: 14 个 whu_* 工具 ── Agent 可调用
  ├── ctx.skills: whu-lib skill ───── 领域知识与调用规范
  └── ctx.webServer: /whu UI ──────── 独立控制台
                │
                │  MCP stdio JSON-RPC（Node 内置模块实现）
                ▼
        python/server.py --transport stdio
                │
        python/lib/*（CAS / 图书馆 HMAC / 教务 / 天气 / 验证码）
```

登录态写入：

```text
$DSH_HOME/whu/session.json
```

如未设置 `DSH_HOME`，则回退到 `~/.dsh/whu/session.json`。插件已把该路径通过 `WHU_SESSION_FILE` 注入 Python Server。

## Skill

`assets/SKILL.md` 在插件 `apply()` 时通过 `ctx.skills.register()` 注册，属性为：

- `name`: `whu-lib`
- `modelInvocable`: `true`
- `userInvocable`: `true`

DSH 的 `skill` 工具加载后，Agent 会得到完整武大工具使用规范（学期映射、分馆映射、预约时间粒度、扫码流程等）。

## 测试

仓库自带无第三方依赖的冒烟测试（使用 `test/fake-whu-mcp.py` 模拟 MCP stdio 服务）：

```bash
npm test
```

覆盖：MCP initialize/tools/list/tools/call、14 个工具注册、`session_id` 自动补齐、工具卡片投影、skill 注册、`/whu` UI 路由与 API、悬浮卡片 `tapIndex` 注入。

## 与 Agent 交互示例

安装并登录后，用户可以直接对 Agent 说：

- “我明天下午有空吗？帮我看看课表、天气和总馆座位，然后给个建议。”
- “查一下我今年第二学期的成绩和 GPA。”
- “工学分馆明天有靠窗的空座吗？帮我预约一个下午两点的。”
- “生成武大登录二维码。”（网页/卡片会显示图片二维码；Agent 对话中调 `whu_login_qr` 并原样输出 ASCII 二维码）

## 已知限制

- 本插件当前只捆绑 **stdio** 后端；未实现 DSH 直连远程 `https://whu-mcp.daoxiang.xyz/sse` 的 transport。需要远程模式时，可扩展 `src/backend.js`。
- 密码登录工具的参数可能进入 DSH 会话日志；对日志保密要求高时，建议优先使用 `whu_login_qr` 扫码登录，或在独立 UI 中完成登录。
- 首次调用工具时才会拉起 Python 进程；若 Python 依赖未安装，错误会在工具结果中返回。
- 独立 UI 仅在 Web profile（存在 `ctx.webServer`）下出现；headless/CLI 中 Agent 工具与 Skill 仍可用。
- Python 凭证文件包含 CASTGC 与图书馆 token，权限取决于用户 DSH 目录，不会记录明文密码。

## License

MIT
