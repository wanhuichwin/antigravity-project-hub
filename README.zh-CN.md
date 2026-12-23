<div align="center">

# Antigravity Project Hub (`project-hub`)

**Google Antigravity 项目化会话管理插件、标题智能分类器与个人工作台**

[English](./README.md) | **简体中文**

</div>

---

为 **Google Antigravity** 打造的项目化会话管理插件与自定义工作台，提供两种使用形态：

1. **模式一（推荐）：Antigravity 原生内置 MCP App 插件 `project-hub`**
   - 直接嵌入 Antigravity 左侧栏（**「项目」**入口）与侧边栏，**100% 复用 Antigravity 会员订阅额度，零额外 API 费用**。
2. **模式二（可选）：独立本地 Web UI（Hybrid SDK + Desktop Sync）**
   - 基于 React + Express + `google-antigravity` Python SDK，支持完全脱离桌面 App 的多轮流式续聊与浏览器内工具/命令审批。

---

## 核心功能（内置插件 `project-hub`）

- **中/英文双语国际化**：自动识别系统语言，底部支持 `中 / EN` 一键即时切换并持久化保存。
- **双视图左侧导航**：
  - **📁 项目**：创建/编辑/删除项目（图标、主题色、本地路径、默认上下文提示），支持拖拽归类与智能发现归类。
  - **🏷️ 标题分类**：三层本地智能分类（自定义关键字规则 → 自动去「续」聚合与高频词聚类 → 内置双语语义主题），支持一键将分类转为正式项目，或配置规则**自动归入指定项目**。
- **高效会话整理**：
  - 支持批量多选（批量移动项目、归档、二次确认删除）。
  - 会话内联重命名（IME 中文输入法防误提交）、置顶、星标、标签管理与归档过滤。
- **跨会话全文检索**：支持跨历史 `transcript.jsonl` 搜索正文内容，高亮展示命中上下文片段并一键直达。
- **项目工作台**：每个项目内置 Markdown 备忘录与常用文件路径收藏（支持一键复制路径或直接唤起 Antigravity 侧栏查看）。
- **增强会话阅读体验**：
  - 打开会话自动滚动到最新消息；Markdown 与代码块完整渲染，提供**代码块一键复制**及**每段对话底部复制/引用按钮**。
  - **右侧「对话导航」目录**：按轮次（`#1`, `#2`…）列出全部对话，点击平滑跳转并高亮，滚动时自动联动当前轮次。
  - **产物（Artifacts）标签页**：直接浏览并复制该会话生成的计划、报告等产物文档。
  - **等待确认高精准提醒**：当后台运行中的会话触发提问（`ask_question`）、产物审阅或特权审批时，顶部自动弹出醒目提示，引导一键跳回原生会话窗口操作，同时避免 Turbo 模式下的误报。
  - **字号可调**：支持 `小 / 标准 / 大 / 特大` 四档字号持久化保存。
- **`/projects` 斜杠命令**：在任意 Antigravity 对话中输入 `/projects`，直接输出带可点击 `conversation://` 跳转链接的项目/标题分类目录，并支持重启后一键自动续连。

---

## 快速安装

### 方式一：安装为 Antigravity 内置插件（推荐）

环境要求：macOS / Linux / Windows 10/11、Python 3.10+、Node.js 18+（仅从源码重新构建前端时需要）。

#### macOS / Linux
```bash
git clone https://github.com/wanhuichwin/antigravity-project-hub.git
cd antigravity-project-hub
./install-plugin.sh --build
```

#### Windows（PowerShell / 双击 `.bat`）
```powershell
git clone https://github.com/wanhuichwin/antigravity-project-hub.git
cd antigravity-project-hub
# 方式 A：PowerShell 运行（如需从源码重新构建前端，追加 -Build 参数）
.\install-plugin.ps1
# 方式 B：直接双击 install-plugin.bat（或在 CMD 运行）
install-plugin.bat
```

安装脚本会自动：
1. 使用预构建的单文件前端包 `plugin/assets/app.html`（传入 `--build` / `-Build` 时从源码重新构建）；
2. 将插件文件部署到 `~/.gemini/config/plugins/project-hub/`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\project-hub\`）；
3. 创建独立 Python 虚拟环境并安装 `mcp>=2.0.0`；
4. 生成指向该虚拟环境的 `mcp_config.json`。

安装完成后：
1. 在 Antigravity 的 **Plugins Manager** 中启用 **`Project Hub · 项目会话管理 (project-hub)`**；
2. 在任意 Antigravity 对话中发送 `/projects 同步连接`（自动写入本机连接凭据并刷新 MCP 服务）；
3. 点击左侧栏新增的 **「项目」** 入口即可使用（如更新插件后界面未刷新，按 `⌘R` / `Ctrl+R` 重载窗口）。

> **提示**：Antigravity 每次重启后会刷新本地连接端口和 CSRF Token；如左下角提示离线，在任意对话发送 `/projects 同步连接` 即可自动恢复实时连接。

### 方式二：运行独立本地 Web UI（可选）

```bash
# macOS / Linux
./start.sh

# Windows（PowerShell 或直接双击 start.bat）
.\start.ps1
```

启动后访问 `http://127.0.0.1:3847`。如需使用独立 SDK 引擎，请在页面左下角 **设置 → 独立 SDK 引擎** 中填入 `GEMINI_API_KEY`（注：Gemini API Key 计费与 Antigravity 会员订阅相互独立）。

---

## 目录结构

```text
antigravity-project-hub/
├── install-plugin.sh              # macOS / Linux 插件一键安装/更新脚本
├── install-plugin.ps1 / .bat      # Windows 插件一键安装/更新套件（PowerShell / 双击 BAT）
├── start.sh                       # macOS / Linux 独立 Web UI 启动脚本
├── start.ps1 / .bat               # Windows 独立 Web UI 启动脚本
├── plugin/                        # Antigravity MCP App 插件源码与配置
│   ├── plugin.json                # 插件清单
│   ├── mcp_config.json            # MCP 服务配置模板
│   ├── requirements.txt           # 插件 Python 依赖 (mcp>=2.0.0)
│   ├── bin/sync-connection.sh     # macOS / Linux 连接凭据同步与 MCP 刷新脚本
│   ├── bin/sync-connection.ps1    # Windows PowerShell 连接凭据同步与 MCP 刷新脚本
│   ├── server/mcp_server.py       # MCP Server (ConversationService 桥接与本地工具)
│   ├── skills/projects/SKILL.md   # /projects 斜杠命令技能
│   ├── ui/                        # MCP App React 前端源码
│   └── assets/                    # 构建后的单文件 app.html 与图标
├── server/                        # 独立 Web UI 后端 (Express + Python SDK Runtime)
└── src/                           # 独立 Web UI 前端与共享国际化/工具模块
```

---

## 隐私与安全说明

- 所有项目分组、关键字规则、备忘录、语言偏好与会话索引均保存在本机（默认 `~/.gemini/config/plugins/project-hub/data/projects.json`），不会上传到任何第三方服务器。
- 本机连接凭据 `connection.json` 以 `0600` 权限仅保存在本地插件数据目录中，且已在 `.gitignore` 中排除 `data/` 目录，避免误提交个人数据。
- 可选环境变量 `PROJECT_HUB_STORE_PATH` 可指定自定义 `projects.json` 路径（例如与独立 Web UI 共享同一份分组数据）。

## License

[MIT](./LICENSE)
