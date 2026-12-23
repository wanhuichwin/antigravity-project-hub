#!/usr/bin/env bash
set -euo pipefail

if [ -z "${ANTIGRAVITY_LS_ADDRESS:-}" ] || [ -z "${ANTIGRAVITY_CSRF_TOKEN:-}" ]; then
  echo "Error: ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN is not set in current shell." >&2
  exit 1
fi

PLUGIN_DATA_DIR="${HOME}/.gemini/config/plugins/project-hub/data"
mkdir -p "${PLUGIN_DATA_DIR}"

python3 - <<'PY'
import json, os
from pathlib import Path
target = Path.home() / ".gemini/config/plugins/project-hub/data/connection.json"
target.write_text(
    json.dumps(
        {
            "lsAddress": os.environ["ANTIGRAVITY_LS_ADDRESS"],
            "csrfToken": os.environ["ANTIGRAVITY_CSRF_TOKEN"],
        },
        indent=2,
    ),
    "utf-8",
)
os.chmod(target, 0o600)
print(f"Synced connection.json -> {os.environ['ANTIGRAVITY_LS_ADDRESS']}")
PY

curl -sS -H "Content-Type: application/json" \
  -H "x-codeium-csrf-token: ${ANTIGRAVITY_CSRF_TOKEN}" \
  -d '{"serverName": "project-hub_projects"}' \
  "http://${ANTIGRAVITY_LS_ADDRESS}/exa.language_server_pb.LanguageServerService/RefreshMcpServers" > /dev/null

echo "Refreshed project-hub_projects MCP server successfully."
