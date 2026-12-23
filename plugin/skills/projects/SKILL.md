---
name: projects
description: List Antigravity conversations grouped by project or title keywords with clickable conversation:// jump links, and auto-reconnect the local plugin after Antigravity restarts. Use when the user runs /projects or asks to browse conversations by project/keywords or sync/reconnect the plugin. / 按「项目」或「标题关键字分类」列出所有 Antigravity 会话并输出可一键点击跳转的 conversation:// 链接，同时支持自动续接 Antigravity 重启后的本地连接。
---

# Project & Keyword Conversation Directory (with Auto-Reconnect)

When the user runs `/projects` or asks to view conversations by project or title keywords (respond in the user's language — English or Chinese):

1. **Auto-Reconnect Check**:
   - If the user asks to sync/reconnect (`/projects sync`, `/projects 同步连接`, "reconnect", "重启后连不上") OR if `project-hub_projects` returns local-cache/connection errors, run the OS-appropriate sync script to write the latest `ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN` and refresh the MCP server:
     - **macOS / Linux**:
       ```bash
       bash ~/.gemini/config/plugins/project-hub/bin/sync-connection.sh
       ```
     - **Windows (PowerShell)**:
       ```powershell
       powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\project-hub\bin\sync-connection.ps1"
       ```
     (If the sandbox blocks localhost access, request running only this single command outside the sandbox.)
2. **By Project (default)**: Call MCP tool `list_projects_directory` on `project-hub_projects` (pass `project_name` if a specific project was requested, and `lang` set to `"en"` or `"zh"` matching the user's language).
3. **By Title Keywords**: When the user asks to group/classify by title keywords ("by keywords", "by title", "按标题分类", "关键字分类", "未归类整理"), call `list_conversations_by_keywords` on `project-hub_projects` (pass `only_unassigned: true` if they only want unassigned conversations, and `lang` set to `"en"` or `"zh"`).
4. **Preserve Clickable Links**: Present the Markdown directory returned by the tool verbatim with all `[Title](conversation://<id>)` links intact.
5. **Tip**: Remind the user that clicking any title jumps straight into that native conversation (100% subscription quota).
