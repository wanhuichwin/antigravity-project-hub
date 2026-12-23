#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
PLUGIN_NAME="project-hub"
TARGET_DIR="${HOME}/.gemini/config/plugins/${PLUGIN_NAME}"
VENV_DIR="${TARGET_DIR}/.venv"

echo "==> Installing Antigravity plugin '${PLUGIN_NAME}' to ${TARGET_DIR}"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is required (Python 3.10+)." >&2
  exit 1
fi

# Build plugin single-file UI if requested or missing
if [ "${1:-}" = "--build" ] || [ ! -f "${REPO_DIR}/plugin/assets/app.html" ]; then
  if ! command -v npm >/dev/null 2>&1; then
    echo "Error: npm is required to build plugin/assets/app.html." >&2
    exit 1
  fi
  echo "==> Building MCP App UI bundle..."
  (
    cd "${REPO_DIR}"
    [ -d node_modules ] || npm install
    npm run build:plugin
  )
fi

mkdir -p "${TARGET_DIR}/assets" "${TARGET_DIR}/bin" "${TARGET_DIR}/server" "${TARGET_DIR}/skills/projects" "${TARGET_DIR}/data"

cp "${REPO_DIR}/plugin/plugin.json" "${TARGET_DIR}/plugin.json"
cp "${REPO_DIR}/plugin/assets/app.html" "${TARGET_DIR}/assets/app.html"
cp "${REPO_DIR}/plugin/assets/logo.svg" "${TARGET_DIR}/assets/logo.svg"
cp "${REPO_DIR}/plugin/bin/sync-connection.sh" "${TARGET_DIR}/bin/sync-connection.sh"
cp "${REPO_DIR}/plugin/bin/sync-connection.ps1" "${TARGET_DIR}/bin/sync-connection.ps1"
cp "${REPO_DIR}/plugin/server/mcp_server.py" "${TARGET_DIR}/server/mcp_server.py"
cp "${REPO_DIR}/plugin/skills/projects/SKILL.md" "${TARGET_DIR}/skills/projects/SKILL.md"
chmod +x "${TARGET_DIR}/bin/sync-connection.sh" "${TARGET_DIR}/server/mcp_server.py"

if [ ! -x "${VENV_DIR}/bin/python" ]; then
  echo "==> Creating isolated Python virtualenv at ${VENV_DIR}..."
  python3 -m venv "${VENV_DIR}"
fi

echo "==> Ensuring Python MCP SDK dependency is installed..."
"${VENV_DIR}/bin/pip" install --quiet --upgrade -r "${REPO_DIR}/plugin/requirements.txt"

# Write mcp_config.json using the installed virtualenv python so Antigravity GUI finds it reliably
cat > "${TARGET_DIR}/mcp_config.json" <<EOF
{
  "mcpServers": {
    "projects": {
      "command": "${VENV_DIR}/bin/python",
      "args": [
        "\${PLUGIN_ROOT}/server/mcp_server.py",
        "--data_dir=\${PLUGIN_DATA}"
      ]
    }
  }
}
EOF

echo ""
echo "Installed '${PLUGIN_NAME}' successfully!"
echo "Next steps:"
echo "  1. Open Antigravity -> Plugins Manager and enable '项目会话管理 (project-hub)'."
echo "  2. In any Antigravity chat, send '/projects 同步连接' to link the local Antigravity service."
echo "  3. Click '项目' in the Antigravity left sidebar (or press Cmd+R to reload)."
