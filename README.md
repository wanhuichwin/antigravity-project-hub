<div align="center">

# Antigravity Project Hub (`project-hub`)

**Project-based conversation manager, smart title classifier & workspace hub for Google Antigravity**

**English** | [简体中文](./README.zh-CN.md)

</div>

---

**Antigravity Project Hub** adds a clean **Projects** navigation and workspace organizer to **Google Antigravity**, available in two modes:

1. **Mode 1 (Recommended): Native Antigravity MCP App Plugin (`project-hub`)**
   - Lives directly inside Antigravity's left sidebar (**Projects**) and side pane.
   - **100% uses your Antigravity subscription quota — zero extra API cost.**
2. **Mode 2 (Optional): Standalone Local Web UI (Hybrid SDK + Desktop Sync)**
   - React + Express + `google-antigravity` Python SDK for standalone multi-turn streaming conversations and in-browser tool/command approvals.

---

## Key Features (Built-in Plugin `project-hub`)

- **Bilingual UI (English / 简体中文)**: Auto-detects system language with a one-click `EN / 中` toggle persisted locally.
- **Dual Left Sidebar Navigation**:
  - **📁 Projects**: Create, edit, and delete projects (icon, accent color, workspace path, default context prompt), drag-and-drop assignment, and smart grouping discovery.
  - **🏷️ By Title**: Three-tier local keyword classifier (Custom Keyword Rules → Auto strip-continuation clustering & shared keyword extraction → Built-in bilingual semantic topics). Promote any category into a formal project in one click, or configure rules to **auto-assign** matching conversations to a target project.
- **Batch & Full Conversation Management**:
  - Multi-select batch mode (move to project, archive, two-step delete).
  - Inline title renaming (IME-safe), pin, star, tags, and archived visibility toggle.
- **Cross-Conversation Full-Text Search**: Search across local `transcript.jsonl` histories with highlighted context snippets and one-click jump.
- **Project Workbench**: Per-project Markdown notes and pinned local file/folder paths (one-click copy or open in Antigravity aux pane).
- **Enhanced Conversation Reader**:
  - Auto-scrolls to the latest message on open; full GFM Markdown rendering with **one-click fenced code block copy** and **per-message bottom copy/quote actions**.
  - **Right-Hand Turn Navigator**: Lists every turn (`#1`, `#2`, …) with smooth click-to-jump highlight, scroll-spy active tracking, and quick Top/Latest buttons.
  - **Artifacts Tab**: Inspect and copy generated plans, reports, and documents directly.
  - **Waiting-for-User Alert**: High-precision detection when a running conversation asks a question (`ask_question`), requests artifact feedback, or waits for privileged approval — prompting you to jump back to the native Antigravity window without false positives in Turbo mode.
  - **Adjustable Font Size**: 4 persisted levels (`Sm / Md / Lg / Xl`).
- **`/projects` Slash Command**: Send `/projects` in any Antigravity chat to print a project/keyword directory with clickable `conversation://` jump links, or `/projects sync` to reconnect after an Antigravity restart.

---

## Quick Start

### Option 1: Install as an Antigravity Built-in Plugin (Recommended)

**Requirements**: macOS, Linux, or Windows 10/11; Python 3.10+; Node.js 18+ (only needed if rebuilding the UI from source).

#### macOS / Linux
```bash
git clone https://github.com/wanhuichwin/antigravity-project-hub.git
cd antigravity-project-hub
./install-plugin.sh --build
```

#### Windows (PowerShell / CMD)
```powershell
git clone https://github.com/wanhuichwin/antigravity-project-hub.git
cd antigravity-project-hub
# Option A: PowerShell (recommended; add -Build to rebuild UI from source)
.\install-plugin.ps1
# Option B: Double-click install-plugin.bat (or run from CMD)
install-plugin.bat
```

The installer automatically:
1. Builds `plugin/assets/app.html` when `--build` / `-Build` is passed (or uses the prebuilt single-file bundle);
2. Installs plugin files to `~/.gemini/config/plugins/project-hub/` (Windows: `%USERPROFILE%\.gemini\config\plugins\project-hub\`);
3. Creates an isolated Python virtual environment and installs `mcp>=2.0.0`;
4. Generates `mcp_config.json` pointing to that virtual environment.

After installation:
1. Open Antigravity **Plugins Manager** and enable **Project Hub (`project-hub`)**;
2. Send `/projects sync` in any Antigravity chat to link the local Antigravity service;
3. Click **Projects** in the left sidebar (press `⌘R` / `Ctrl+R` if updating an existing install).

> **Tip**: Antigravity rotates its local port and CSRF token on each restart. If the plugin shows offline mode, simply send `/projects sync` in any chat to reconnect automatically.

### Option 2: Run Standalone Local Web UI (Optional)

```bash
# macOS / Linux
./start.sh

# Windows (PowerShell or double-click start.bat)
.\start.ps1
```

Then open `http://127.0.0.1:3847`. To use the standalone SDK engine, configure your `GEMINI_API_KEY` under **Settings → Standalone SDK Engine** (note: Gemini API billing is separate from your Antigravity subscription).

---

## Repository Structure

```text
antigravity-project-hub/
├── install-plugin.sh              # One-click installer/updater for macOS & Linux
├── install-plugin.ps1 / .bat      # One-click installer/updater for Windows (PowerShell / CMD)
├── start.sh                       # Standalone Web UI launcher for macOS & Linux
├── start.ps1 / .bat               # Standalone Web UI launcher for Windows
├── plugin/                        # Antigravity MCP App plugin source & manifest
│   ├── plugin.json                # Plugin manifest
│   ├── mcp_config.json            # MCP server config template
│   ├── requirements.txt           # Plugin Python dependency (mcp>=2.0.0)
│   ├── bin/sync-connection.sh     # macOS/Linux credential sync & MCP refresh script
│   ├── bin/sync-connection.ps1    # Windows PowerShell credential sync & MCP refresh script
│   ├── server/mcp_server.py       # MCP Server (ConversationService bridge & local tools)
│   ├── skills/projects/SKILL.md   # /projects slash-command skill
│   ├── ui/                        # MCP App React UI source
│   └── assets/                    # Built single-file app.html & logo
├── server/                        # Standalone Web UI backend (Express + Python SDK Runtime)
└── src/                           # Standalone Web UI frontend + shared i18n/utils
```

---

## Privacy & Security

- All project groupings, keyword rules, notes, and preferences are stored locally (default: `~/.gemini/config/plugins/project-hub/data/projects.json`) and never uploaded to third-party servers.
- Local credentials (`connection.json`) are saved with `0600` permissions inside the plugin data directory; `data/` is gitignored.
- Set `PROJECT_HUB_STORE_PATH` if you want to point the plugin to a custom `projects.json` location (e.g., to share state with the standalone Web UI).

## License

[MIT](./LICENSE)
