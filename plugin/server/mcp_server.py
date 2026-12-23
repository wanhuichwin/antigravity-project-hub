#!/usr/bin/env python3
"""
Antigravity Built-in MCP App Server: Project Hub (项目会话管理)
- Exposes `open_projects` with `global` (left sidebar) and `aux_pane` entrypoints.
- Serves `ui://project-hub/app.html` single-file MCP App UI.
- Bridges directly to local Antigravity `ConversationService` (100% subscription quota, zero extra API cost)
  and shares project grouping metadata in `projects.json`.
"""

from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import os
import re
import secrets
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from mcp import types as mcp_types
from mcp.server.mcpserver import MCPServer

APP_URI = "ui://project-hub/app.html"

PANE_META = {
    "ui": {"resourceUri": APP_URI},
    "com.google.antigravity/ui": {
        "entrypoints": [
            {"type": "global", "title": "项目"},
            {"type": "aux_pane", "title": "项目"},
        ]
    },
}

APP_ONLY_META = {"ui": {"visibility": ["app"]}}

PROJECT_COLORS = [
    "#2563eb",
    "#6366f1",
    "#8b5cf6",
    "#ec4899",
    "#ef4444",
    "#f97316",
    "#eab308",
    "#10b981",
    "#14b8a6",
    "#06b6d4",
    "#64748b",
]

PROJECT_ICONS = [
    "folder",
    "rocket",
    "cpu",
    "code",
    "layers",
    "sparkles",
    "terminal",
    "book",
    "globe",
    "shield",
    "database",
    "briefcase",
]

_shared_store_env = (os.environ.get("PROJECT_HUB_STORE_PATH") or "").strip()
SHARED_WEB_DATA_FILE = Path(_shared_store_env).expanduser() if _shared_store_env else None
BRAIN_DIR = Path(
    os.environ.get("ANTIGRAVITY_BRAIN_DIR")
    or (Path.home() / ".gemini" / "antigravity" / "brain")
)
SCRIPT_DIR = Path(__file__).resolve().parent
PLUGIN_ROOT = SCRIPT_DIR.parent

parser = argparse.ArgumentParser(add_help=False)
parser.add_argument("--data_dir", default=str(PLUGIN_ROOT / "data"))
ARGS, _ = parser.parse_known_args()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def get_projects_file() -> Path:
    if SHARED_WEB_DATA_FILE and SHARED_WEB_DATA_FILE.parent.exists():
        return SHARED_WEB_DATA_FILE
    p = Path(ARGS.data_dir) / "projects.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def load_store() -> dict[str, Any]:
    p = get_projects_file()
    default = {
        "projects": [],
        "assignments": {},
        "localConversations": [],
        "keywordRules": [],
        "preferences": {"expandedProjectIds": [], "unassignedExpanded": True, "fontSize": "md"},
    }
    if not p.exists():
        save_store(default)
        return default
    try:
        raw = json.loads(p.read_text("utf-8"))
        return {
            "projects": raw.get("projects") if isinstance(raw.get("projects"), list) else [],
            "assignments": raw.get("assignments") if isinstance(raw.get("assignments"), dict) else {},
            "localConversations": raw.get("localConversations")
            if isinstance(raw.get("localConversations"), list)
            else [],
            "keywordRules": raw.get("keywordRules") if isinstance(raw.get("keywordRules"), list) else [],
            "preferences": raw.get("preferences") or default["preferences"],
        }
    except Exception:
        return default


def save_store(store: dict[str, Any]) -> None:
    p = get_projects_file()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(store, ensure_ascii=False, indent=2), "utf-8")
    tmp.replace(p)


def get_connection_file() -> Path:
    p = Path(ARGS.data_dir) / "connection.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def load_connection_credentials() -> tuple[str, str]:
    addr = (os.environ.get("ANTIGRAVITY_LS_ADDRESS") or "").strip()
    token = (os.environ.get("ANTIGRAVITY_CSRF_TOKEN") or "").strip()
    if addr and token:
        return addr, token
    for candidate in (
        get_connection_file(),
        PLUGIN_ROOT / "data" / "connection.json",
    ):
        if candidate.exists():
            try:
                saved = json.loads(candidate.read_text("utf-8"))
                addr = addr or str(saved.get("lsAddress") or "").strip()
                token = token or str(saved.get("csrfToken") or "").strip()
                if addr and token:
                    return addr, token
            except Exception:
                pass
    return addr, token


def save_connection_credentials(ls_address: str, csrf_token: str) -> None:
    clean_addr = re.sub(r"^https?://", "", (ls_address or "").strip()).rstrip("/")
    clean_token = (csrf_token or "").strip()
    payload = json.dumps({"lsAddress": clean_addr, "csrfToken": clean_token}, indent=2)
    for target in (get_connection_file(), PLUGIN_ROOT / "data" / "connection.json"):
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(payload, "utf-8")
            os.chmod(target, 0o600)
        except Exception:
            pass


def call_ls_conversation_service(method: str, payload: dict[str, Any]) -> dict[str, Any]:
    addr, token = load_connection_credentials()
    if not addr or not token:
        raise RuntimeError(
            "未配置本机 Antigravity 连接凭据（请点击左下角状态栏填写 ANTIGRAVITY_LS_ADDRESS 与 CSRF Token）"
        )

    url = f"http://{addr}/product.v1.ConversationService/{method}"
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "x-antigravity-csrf-token": token,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            text = resp.read().decode("utf-8")
            return json.loads(text) if text else {}
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="ignore")
        except Exception:
            pass
        raise RuntimeError(f"Antigravity API HTTP {exc.code}: {body or exc.reason}") from exc
    except Exception as exc:
        raise RuntimeError(f"无法连接 Antigravity 服务 ({addr}): {exc}") from exc


def list_live_conversations(include_archived: bool = False) -> tuple[list[dict[str, Any]], bool, str | None]:
    try:
        all_convs: list[dict[str, Any]] = []
        page_token = ""
        for _ in range(4):
            body: dict[str, Any] = {"pageSize": 100, "includeArchived": include_archived}
            if page_token:
                body["pageToken"] = page_token
            resp = call_ls_conversation_service("ListConversations", body)
            batch = resp.get("conversations") or []
            all_convs.extend(batch)
            page_token = resp.get("nextPageToken") or ""
            if not page_token:
                break
        return all_convs, True, None
    except Exception as exc:
        return scan_brain_fallback(), False, str(exc)


def is_safe_conv_id(cid: str) -> bool:
    return bool(re.fullmatch(r"[a-zA-Z0-9_-]{8,80}", cid or ""))


def clean_user_content(raw: str) -> str:
    if not raw:
        return ""
    m = re.search(r"<USER_REQUEST>\s*([\s\S]*?)\s*</USER_REQUEST>", raw, re.IGNORECASE)
    if m:
        return m.group(1).strip()
    cleaned = re.sub(r"<ADDITIONAL_METADATA>[\s\S]*?</ADDITIONAL_METADATA>", "", raw, flags=re.IGNORECASE)
    cleaned = re.sub(r"<USER_SETTINGS_CHANGE>[\s\S]*?</USER_SETTINGS_CHANGE>", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def scan_brain_fallback() -> list[dict[str, Any]]:
    try:
        if not BRAIN_DIR.exists():
            return []
        entries = list(BRAIN_DIR.iterdir())
    except OSError:
        return []
    out: list[dict[str, Any]] = []
    for entry in entries:
        if not entry.is_dir() or not is_safe_conv_id(entry.name):
            continue
        tpath = entry / ".system_generated" / "logs" / "transcript.jsonl"
        if not tpath.exists():
            continue
        try:
            stat = tpath.stat()
            first_line = ""
            with tpath.open("r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    if line.strip():
                        first_line = line.strip()
                        break
            summary = ""
            created = datetime.fromtimestamp(stat.st_ctime, tz=timezone.utc).isoformat().replace("+00:00", "Z")
            if first_line:
                step = json.loads(first_line)
                summary = clean_user_content(str(step.get("content") or ""))
                if step.get("created_at"):
                    created = str(step["created_at"])
            updated = datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat().replace("+00:00", "Z")
            out.append(
                {
                    "id": entry.name,
                    "metadata": {
                        "createTime": created,
                        "projectId": "outside-of-project",
                        "rootConversationId": entry.name,
                    },
                    "annotations": {
                        "title": (summary[:48] if summary else f"会话 {entry.name[:8]}"),
                    },
                    "state": {
                        "summary": summary[:280],
                        "runState": "RUN_STATE_IDLE",
                        "updateTime": updated,
                    },
                }
            )
        except Exception:
            continue
    out.sort(key=lambda c: c.get("state", {}).get("updateTime", ""), reverse=True)
    return out


def resolve_project_id(conv: dict[str, Any], projects: list[dict[str, Any]], assignments: dict[str, str]) -> str | None:
    pids = {p["id"] for p in projects}
    gid = (conv.get("annotations") or {}).get("conversationGroupId")
    if gid and gid in pids:
        return gid
    assigned = assignments.get(conv.get("id", ""))
    if assigned and assigned in pids:
        return assigned
    native_pid = (conv.get("metadata") or {}).get("projectId")
    if native_pid and native_pid != "outside-of-project":
        for p in projects:
            if p.get("nativeProjectId") == native_pid:
                return p["id"]
    return None


def build_suggestions(
    conversations: list[dict[str, Any]],
    projects: list[dict[str, Any]],
    assignments: dict[str, str],
) -> list[dict[str, Any]]:
    buckets: dict[str, dict[str, Any]] = {}
    for conv in conversations:
        if (conv.get("annotations") or {}).get("archived"):
            continue
        if resolve_project_id(conv, projects, assignments):
            continue
        title = (conv.get("annotations") or {}).get("title") or (conv.get("state") or {}).get("summary") or ""
        tags = list(
            dict.fromkeys(
                [
                    t
                    for t in (
                        ((conv.get("annotations") or {}).get("tags") or [])
                        + ((conv.get("metadata") or {}).get("tags") or [])
                    )
                    if t
                ]
            )
        )
        native_pid = (conv.get("metadata") or {}).get("projectId") or ""
        key = None
        label = None
        reason = ""
        bound_native = ""

        if native_pid and native_pid != "outside-of-project":
            key = f"native:{native_pid}"
            label = f"{title[:14]} (工作区)" if title else f"工作区 {native_pid[:8]}"
            reason = f"来自 Antigravity 原生工作区 ({native_pid[:8]}…)"
            bound_native = native_pid
        elif tags:
            key = f"tag:{tags[0].lower()}"
            label = tags[0]
            reason = f"按标签「{tags[0]}」自动聚合"
        elif " - " in title:
            prefix = title.split(" - ", 1)[0].strip()
            if 2 <= len(prefix) <= 24:
                key = f"prefix:{prefix.lower()}"
                label = prefix
                reason = f"按标题前缀「{prefix}」识别"

        if key:
            if key not in buckets:
                buckets[key] = {
                    "key": key,
                    "suggestedName": label,
                    "reason": reason,
                    "nativeProjectId": bound_native,
                    "color": PROJECT_COLORS[(len(projects) + len(buckets)) % len(PROJECT_COLORS)],
                    "icon": "code" if bound_native else "layers",
                    "conversations": [],
                }
            buckets[key]["conversations"].append(
                {
                    "id": conv["id"],
                    "title": (conv.get("annotations") or {}).get("title")
                    or ((conv.get("state") or {}).get("summary") or "")[:50]
                    or conv["id"],
                }
            )
    return sorted(buckets.values(), key=lambda x: len(x["conversations"]), reverse=True)


BUILTIN_KEYWORD_TOPICS: list[dict[str, Any]] = [
    {
        "id": "topic_ai_model",
        "name": "AI 模型与推理",
        "nameEn": "AI Models & Inference",
        "color": "#6366f1",
        "keywords": [
            "大模型", "模型", "推理", "token", "vllm", "inference", "embedding", "gemini",
            "claude", "opus", "sonnet", "gpt", "deepseek", "llm", "ai", "agent", "prompt", "rag",
        ],
    },
    {
        "id": "topic_antigravity_ui",
        "name": "Antigravity 与 UI 定制",
        "nameEn": "Antigravity & UI Customization",
        "color": "#2563eb",
        "keywords": [
            "antigravity", "anti-gravity", "反重力", "汉化", "ui", "前端", "插件", "mcp", "react", "css", "tailwind",
        ],
    },
    {
        "id": "topic_dev_env",
        "name": "开发工具与环境配置",
        "nameEn": "Dev Tools & Environment",
        "color": "#10b981",
        "keywords": [
            "maven", "settings", "xml", "git", "docker", "k8s", "kubernetes", "nginx",
            "linux", "mac", "shell", "python", "java", "node", "npm", "pip", "conda", "配置", "部署", "环境",
        ],
    },
    {
        "id": "topic_browser",
        "name": "浏览器与端侧生态",
        "nameEn": "Browser & Client Ecosystem",
        "color": "#f97316",
        "keywords": ["browser", "dia", "chrome", "safari", "ios", "android", "浏览器", "插件", "生态"],
    },
    {
        "id": "topic_design_doc",
        "name": "需求与设计文档",
        "nameEn": "Specs & Design Docs",
        "color": "#8b5cf6",
        "keywords": ["详细设计", "需求", "方案", "架构", "文档", "教程", "指南", "评审", "总结", "报告", "spec", "design", "architecture", "rfc"],
    },
]

EN_STOPWORDS = {
    "the", "a", "an", "and", "or", "for", "with", "from", "to", "in", "on", "of", "by", "at", "as",
    "is", "are", "how", "what", "why", "can", "custom", "design", "analysis", "comparison",
    "location", "limitations", "ecosystem", "guide", "tutorial", "setup", "update", "fix", "new",
    "file", "xml", "json", "cn", "v1", "v2", "v3",
}


def strip_continuation_suffix(title: str) -> str:
    t = (title or "").strip()
    while True:
        cleaned = re.sub(
            r"(?:\s*[·•\-—–|/]\s*续|\s*[\(（]\s*续\s*[\)）]|\s+续)$",
            "",
            t,
        ).strip()
        if cleaned == t:
            break
        t = cleaned
    return t


def extract_title_keywords(base_title: str) -> list[str]:
    if not base_title:
        return []
    kws: list[str] = []
    # Normalize "Anti-Gravity" -> "antigravity"
    norm = re.sub(r"anti[\s\-_]gravity", "Antigravity", base_title, flags=re.IGNORECASE)

    # 1) Multi-word English product phrases (e.g. "Dia Browser", "AI Models", "Maven Settings")
    for m in re.finditer(r"[A-Za-z][A-Za-z0-9.+#-]*(?:\s+[A-Za-z][A-Za-z0-9.+#-]*){0,1}", norm):
        phrase = m.group(0).strip()
        words = [w for w in re.split(r"\s+", phrase) if w.lower() not in EN_STOPWORDS and len(w) >= 2]
        if len(words) == 2:
            kws.append(" ".join(words))
        for w in words:
            if w.lower() not in EN_STOPWORDS and len(w) >= 2:
                kws.append(w)

    # 2) Chinese segments (2..8 chars) split by punctuation / common particles
    for seg in re.split(r"[\s\-—–·•,，。:：/\\()（）【】\[\]与和及的在关于]+", norm):
        if re.fullmatch(r"[\u4e00-\u9fff]{2,10}", seg):
            kws.append(seg)
            # Also extract 2-4 char meaningful prefixes for long Chinese phrases
            if len(seg) >= 6:
                kws.append(seg[:4])

    # Deduplicate preserving order (case-insensitive)
    seen: set[str] = set()
    unique: list[str] = []
    for k in kws:
        kl = k.lower()
        if kl not in seen:
            seen.add(kl)
            unique.append(k)
    return unique


def classify_conversations_by_title(
    conversations: list[dict[str, Any]],
    keyword_rules: list[dict[str, Any]],
    only_unassigned: bool = False,
) -> list[dict[str, Any]]:
    pool = [
        c
        for c in conversations
        if not (c.get("annotations") or {}).get("archived")
        and (not only_unassigned or not c.get("uiProjectId"))
    ]

    categories: list[dict[str, Any]] = []
    assigned_ids: set[str] = set()

    def get_title(c: dict[str, Any]) -> str:
        ann = c.get("annotations") or {}
        st = c.get("state") or {}
        return (ann.get("title") or st.get("summary") or c["id"][:8]).strip()

    # Tier 1: User-defined custom keyword rules
    for idx, rule in enumerate(keyword_rules):
        r_name = (rule.get("name") or "").strip()
        r_kws = [str(k).strip() for k in (rule.get("keywords") or []) if str(k).strip()]
        if not r_name or not r_kws:
            continue
        matched_ids = []
        for c in pool:
            if c["id"] in assigned_ids:
                continue
            title_lower = get_title(c).lower()
            if any(kw.lower() in title_lower for kw in r_kws):
                matched_ids.append(c["id"])
                assigned_ids.add(c["id"])
        categories.append(
            {
                "id": rule.get("id") or f"rule_{idx}",
                "name": r_name,
                "source": "rule",
                "color": rule.get("color") or PROJECT_COLORS[idx % len(PROJECT_COLORS)],
                "keywords": r_kws,
                "conversationIds": matched_ids,
            }
        )

    remaining = [c for c in pool if c["id"] not in assigned_ids]

    # Tier 2A: Exact normalized base title match (after stripping "· 续") with >= 2 conversations
    base_groups: dict[str, list[dict[str, Any]]] = {}
    base_display: dict[str, str] = {}
    for c in remaining:
        base = strip_continuation_suffix(get_title(c))
        key = base.lower()
        base_groups.setdefault(key, []).append(c)
        if key not in base_display or len(base) < len(base_display[key]):
            base_display[key] = base

    for key, group in sorted(base_groups.items(), key=lambda kv: len(kv[1]), reverse=True):
        if len(group) >= 2:
            raw_label = base_display[key]
            # Shorten label neatly using top keyword phrase if title is long
            kws = extract_title_keywords(raw_label)
            short_name = raw_label if len(raw_label) <= 18 else (kws[0] if kws else raw_label[:18])
            cids = [c["id"] for c in group]
            assigned_ids.update(cids)
            categories.append(
                {
                    "id": f"auto_base_{secrets.token_hex(3)}",
                    "name": short_name,
                    "source": "auto_cluster",
                    "color": PROJECT_COLORS[len(categories) % len(PROJECT_COLORS)],
                    "keywords": kws[:3] if kws else [raw_label[:20]],
                    "conversationIds": cids,
                }
            )

    remaining = [c for c in pool if c["id"] not in assigned_ids]

    # Tier 2B: Shared extracted keyword across >= 2 remaining conversations
    kw_to_convs: dict[str, list[dict[str, Any]]] = {}
    kw_display: dict[str, str] = {}
    for c in remaining:
        base = strip_continuation_suffix(get_title(c))
        for kw in extract_title_keywords(base):
            kl = kw.lower()
            kw_to_convs.setdefault(kl, [])
            if c not in kw_to_convs[kl]:
                kw_to_convs[kl].append(c)
            kw_display.setdefault(kl, kw)

    for kl, group in sorted(
        kw_to_convs.items(),
        key=lambda kv: (len(kv[1]), len(kv[0])),
        reverse=True,
    ):
        avail = [c for c in group if c["id"] not in assigned_ids]
        if len(avail) >= 2:
            cids = [c["id"] for c in avail]
            assigned_ids.update(cids)
            categories.append(
                {
                    "id": f"auto_kw_{kl[:16]}",
                    "name": kw_display[kl],
                    "source": "auto_keyword",
                    "color": PROJECT_COLORS[len(categories) % len(PROJECT_COLORS)],
                    "keywords": [kw_display[kl]],
                    "conversationIds": cids,
                }
            )

    remaining = [c for c in pool if c["id"] not in assigned_ids]

    # Tier 3: Built-in bilingual semantic keyword topics for singletons
    for topic in BUILTIN_KEYWORD_TOPICS:
        matched_ids = []
        matched_kws: list[str] = []
        for c in remaining:
            if c["id"] in assigned_ids:
                continue
            tl = strip_continuation_suffix(get_title(c)).lower()
            hit = next((kw for kw in topic["keywords"] if kw.lower() in tl), None)
            if hit:
                matched_ids.append(c["id"])
                assigned_ids.add(c["id"])
                if hit not in matched_kws:
                    matched_kws.append(hit)
        if matched_ids:
            categories.append(
                {
                    "id": topic["id"],
                    "name": topic["name"],
                    "nameEn": topic.get("nameEn") or topic["name"],
                    "source": "builtin_topic",
                    "color": topic["color"],
                    "keywords": matched_kws[:4],
                    "conversationIds": matched_ids,
                }
            )

    leftover = [c["id"] for c in pool if c["id"] not in assigned_ids]
    if leftover:
        categories.append(
            {
                "id": "cat_other",
                "name": "其他会话",
                "nameEn": "Other Conversations",
                "source": "other",
                "color": "#64748b",
                "keywords": [],
                "conversationIds": leftover,
            }
        )

    return categories


def apply_auto_assign_rules(
    convs: list[dict[str, Any]],
    store: dict[str, Any],
    connected: bool,
) -> int:
    rules = store.get("keywordRules") or []
    projects = store.get("projects") or []
    valid_pids = {p["id"] for p in projects}
    active_rules = [
        r
        for r in rules
        if r.get("autoProjectId")
        and r["autoProjectId"] in valid_pids
        and (r.get("keywords") or [])
    ]
    if not active_rules:
        return 0

    assignments = store["assignments"]
    changed_pairs: list[tuple[str, str]] = []
    for c in convs:
        if (c.get("annotations") or {}).get("archived"):
            continue
        if resolve_project_id(c, projects, assignments):
            continue
        title = (
            (c.get("annotations") or {}).get("title")
            or (c.get("state") or {}).get("summary")
            or ""
        ).lower()
        if not title:
            continue
        for r in active_rules:
            if any(str(kw).strip().lower() in title for kw in r["keywords"] if str(kw).strip()):
                target_pid = r["autoProjectId"]
                assignments[c["id"]] = target_pid
                changed_pairs.append((c["id"], target_pid))
                break

    if changed_pairs:
        save_store(store)
        if connected:
            for cid, pid in changed_pairs:
                try:
                    call_ls_conversation_service(
                        "UpdateConversation",
                        {"conversationId": cid, "annotations": {"conversationGroupId": pid}},
                    )
                except Exception:
                    pass
    return len(changed_pairs)


def list_conversation_artifacts(conversation_id: str) -> list[dict[str, Any]]:
    if not is_safe_conv_id(conversation_id):
        return []
    cdir = BRAIN_DIR / conversation_id
    try:
        if not cdir.exists() or not cdir.is_dir():
            return []
        entries = list(cdir.iterdir())
    except OSError:
        return []
    artifacts: list[dict[str, Any]] = []
    for entry in entries:
        if entry.name.startswith(".") or entry.name in ("scratch", "browser_sandbox", "browser_evidence"):
            continue
        if entry.is_file():
            try:
                st = entry.stat()
                artifacts.append(
                    {
                        "name": entry.name,
                        "size": st.st_size,
                        "updatedAt": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc)
                        .isoformat()
                        .replace("+00:00", "Z"),
                        "isMarkdown": entry.name.lower().endswith(".md"),
                        "path": str(entry),
                    }
                )
            except OSError:
                continue
    artifacts.sort(key=lambda a: a["updatedAt"], reverse=True)
    return artifacts


def search_transcripts_fulltext(
    conversations: list[dict[str, Any]],
    query: str,
    project_id: str = "",
    limit: int = 30,
) -> list[dict[str, Any]]:
    q = (query or "").strip()
    if not q:
        return []
    ql = q.lower()
    # Normalize conversation://<id> or Markdown [title](conversation://<id>) so pasting a link finds the exact conversation
    id_q = re.sub(r"^\[.*?\]\((conversation://[^)]+)\)$", r"\1", ql, flags=re.IGNORECASE)
    id_q = re.sub(r"^conversation://", "", id_q, flags=re.IGNORECASE).strip()
    results: list[dict[str, Any]] = []

    for c in conversations:
        if project_id and c.get("uiProjectId") != project_id:
            continue
        cid = c["id"]
        ann = c.get("annotations") or {}
        st = c.get("state") or {}
        title = (ann.get("title") or st.get("summary") or cid[:8]).strip()
        snippets: list[dict[str, Any]] = []
        match_count = 0
        exact_id_hit = False

        if id_q and id_q in cid.lower():
            idx = cid.lower().find(id_q)
            exact_id_hit = True
            match_count += 100 if cid.lower() == id_q else 20
            snippets.append(
                {
                    "role": "id",
                    "before": "conversation://" + cid[:idx],
                    "match": cid[idx : idx + len(id_q)],
                    "after": cid[idx + len(id_q) :],
                    "timestamp": st.get("updateTime"),
                }
            )

        if ql in title.lower():
            idx = title.lower().find(ql)
            match_count += 1
            snippets.append(
                {
                    "role": "title",
                    "before": title[max(0, idx - 30) : idx],
                    "match": title[idx : idx + len(q)],
                    "after": title[idx + len(q) : idx + len(q) + 50],
                    "timestamp": st.get("updateTime"),
                }
            )

        msgs = read_transcript_preview(cid, limit=120)
        for m in msgs:
            text = m.get("content") or ""
            tl = text.lower()
            pos = 0
            while True:
                idx = tl.find(ql, pos)
                if idx == -1:
                    break
                match_count += 1
                if len(snippets) < 3:
                    before = text[max(0, idx - 45) : idx].replace("\n", " ")
                    matched = text[idx : idx + len(q)]
                    after = text[idx + len(q) : idx + len(q) + 65].replace("\n", " ")
                    snippets.append(
                        {
                            "role": m.get("role") or "assistant",
                            "before": ("…" if idx > 45 else "") + before,
                            "match": matched,
                            "after": after + ("…" if idx + len(q) + 65 < len(text) else ""),
                            "timestamp": m.get("timestamp"),
                        }
                    )
                pos = idx + max(1, len(ql))
                if match_count >= 50 and not exact_id_hit:
                    break

        if match_count > 0:
            results.append(
                {
                    "conversationId": cid,
                    "title": title,
                    "uiProjectId": c.get("uiProjectId"),
                    "updateTime": st.get("updateTime") or (c.get("metadata") or {}).get("createTime"),
                    "matchCount": match_count,
                    "snippets": snippets,
                }
            )

    results.sort(key=lambda r: (r["matchCount"], r.get("updateTime") or ""), reverse=True)
    return results[:limit]


def build_workspace_payload(include_archived: bool = False) -> dict[str, Any]:
    store = load_store()
    convs, connected, err = list_live_conversations(include_archived=include_archived)
    auto_assigned = apply_auto_assign_rules(convs, store, connected)
    projects = store["projects"]
    assignments = store["assignments"]
    keyword_rules = store.get("keywordRules") or []

    enriched = []
    for c in convs:
        item = dict(c)
        item["uiProjectId"] = resolve_project_id(c, projects, assignments)
        enriched.append(item)

    enriched.sort(
        key=lambda c: (c.get("state") or {}).get("updateTime")
        or (c.get("metadata") or {}).get("createTime")
        or "",
        reverse=True,
    )
    suggestions = build_suggestions(enriched, projects, assignments)
    title_categories = classify_conversations_by_title(enriched, keyword_rules, only_unassigned=False)
    unassigned_title_categories = classify_conversations_by_title(
        enriched, keyword_rules, only_unassigned=True
    )

    addr, _ = load_connection_credentials()
    return {
        "connected": connected,
        "lsAddress": addr,
        "error": err,
        "mode": "live" if connected else "local_brain",
        "autoAssignedCount": auto_assigned,
        "projects": projects,
        "conversations": enriched,
        "suggestions": suggestions,
        "keywordRules": keyword_rules,
        "titleCategories": title_categories,
        "unassignedTitleCategories": unassigned_title_categories,
        "preferences": store.get("preferences") or {"fontSize": "md"},
    }


def read_transcript_preview(conversation_id: str, limit: int = 60) -> list[dict[str, Any]]:
    if not is_safe_conv_id(conversation_id):
        return []
    tpath = BRAIN_DIR / conversation_id / ".system_generated" / "logs" / "transcript.jsonl"
    if not tpath.exists():
        return []
    messages: list[dict[str, Any]] = []
    current_asst: dict[str, Any] | None = None

    def flush():
        nonlocal current_asst
        if current_asst and (current_asst["content"] or current_asst["toolCount"] > 0):
            messages.append(current_asst)
        current_asst = None

    try:
        for line in tpath.read_text("utf-8", errors="ignore").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                step = json.loads(line)
            except Exception:
                continue
            stype = step.get("type") or ""
            source = step.get("source") or ""
            if stype == "USER_INPUT" or source == "USER_EXPLICIT":
                flush()
                txt = clean_user_content(str(step.get("content") or step.get("text") or ""))
                if txt:
                    messages.append(
                        {
                            "role": "user",
                            "content": txt[:8000],
                            "timestamp": step.get("created_at"),
                        }
                    )
            elif stype == "PLANNER_RESPONSE":
                if current_asst is None:
                    current_asst = {
                        "role": "assistant",
                        "content": "",
                        "model": step.get("model") or "",
                        "toolCount": 0,
                        "timestamp": step.get("created_at"),
                    }
                txt = str(step.get("content") or step.get("response") or step.get("text") or "").strip()
                if txt:
                    combined = (
                        f"{current_asst['content']}\n\n{txt}" if current_asst["content"] else txt
                    )
                    current_asst["content"] = combined[:16000]
                tcs = step.get("tool_calls") or []
                if isinstance(tcs, list):
                    current_asst["toolCount"] += len(tcs)
        flush()
    except Exception:
        return []
    return messages[-limit:]


def ok_result(summary_text: str, structured: dict[str, Any]) -> mcp_types.CallToolResult:
    return mcp_types.CallToolResult(
        content=[mcp_types.TextContent(type="text", text=summary_text)],
        structured_content=structured,
    )


mcp = MCPServer("project-hub")


@mcp.resource(
    APP_URI,
    name="项目会话管理面板",
    mime_type="text/html;profile=mcp-app",
    meta={"ui": {"prefersBorder": False}},
)
def app_html() -> str:
    override = os.environ.get("PROJECT_HUB_APP_HTML")
    candidates = [
        Path(override) if override else None,
        PLUGIN_ROOT / "assets" / "app.html",
    ]
    for p in candidates:
        if p and p.exists():
            return p.read_text("utf-8")
    return "<!doctype html><html><body><p>Project Hub UI bundle not found.</p></body></html>"


@mcp.tool(
    name="open_projects",
    title="项目",
    description="打开 Antigravity 内置「项目」会话管理面板，按项目树归类、检索、管理并新建会话。",
    meta=PANE_META,
)
def open_projects(include_archived: bool = False) -> mcp_types.CallToolResult:
    data = build_workspace_payload(include_archived=include_archived)
    summary = (
        f"已打开项目会话管理面板：共 {len(data['projects'])} 个项目、"
        f"{len(data['conversations'])} 个会话"
        f"（连接状态：{'实时同步' if data['connected'] else '本地缓存'}）。"
    )
    return ok_result(summary, data)


@mcp.tool(
    name="list_projects_directory",
    title="Project Conversation Directory / 按项目列出可跳转会话目录",
    description="Return a Markdown directory of all Antigravity conversations grouped by project with clickable conversation:// jump links. / 按「项目」分组返回所有 Antigravity 会话的 Markdown 目录，每条会话均附带原生可点击的 conversation:// 跳转链接。",
)
def list_projects_directory(
    project_name: str = "",
    include_archived: bool = False,
    lang: str = "",
) -> mcp_types.CallToolResult:
    data = build_workspace_payload(include_archived=include_archived)
    projects = data["projects"]
    conversations = data["conversations"]
    pref_lang = (lang or (data.get("preferences") or {}).get("language") or "zh").strip().lower()
    is_en = pref_lang.startswith("en")

    filter_q = (project_name or "").strip().lower()
    by_proj: dict[str, list[dict[str, Any]]] = {p["id"]: [] for p in projects}
    unassigned: list[dict[str, Any]] = []

    for c in conversations:
        pid = c.get("uiProjectId")
        if pid and pid in by_proj:
            by_proj[pid].append(c)
        else:
            unassigned.append(c)

    def fmt_conv(c: dict[str, Any]) -> str:
        ann = c.get("annotations") or {}
        st = c.get("state") or {}
        title = (ann.get("title") or st.get("summary") or c["id"][:8]).strip().replace("\n", " ")
        if len(title) > 64:
            title = title[:64] + "…"
        title = title.replace("[", "(").replace("]", ")") if is_en else title.replace("[", "【").replace("]", "】")
        badges = []
        if st.get("runState") == "RUN_STATE_RUNNING":
            badges.append("🟢Running" if is_en else "🟢运行中")
        if ann.get("pinned"):
            badges.append("📌Pinned" if is_en else "📌置顶")
        if ann.get("starred"):
            badges.append("⭐Starred" if is_en else "⭐星标")
        badge_str = f" {' '.join(badges)}" if badges else ""
        return f"- [{title}](conversation://{c['id']}){badge_str}"

    header = (
        "### Project Conversation Directory (click any title to jump directly)"
        if is_en
        else "### 项目会话目录（点击任意标题直接进入原会话续聊）"
    )
    lines: list[str] = [header, ""]

    matched_any = False
    for p in projects:
        if filter_q and filter_q not in p["name"].lower():
            continue
        matched_any = True
        items = by_proj.get(p["id"]) or []
        desc = f" — {p['description']}" if p.get("description") else ""
        lines.append(f"#### 📁 {p['name']} ({len(items)}){desc}")
        if not items:
            lines.append("- *(No conversations yet)*" if is_en else "- *（暂无会话）*")
        else:
            for c in items:
                lines.append(fmt_conv(c))
        lines.append("")

    if not filter_q or filter_q in ("未归类", "unassigned"):
        matched_any = True
        lines.append(
            f"#### 📥 Unassigned Conversations ({len(unassigned)})"
            if is_en
            else f"#### 📥 未归类会话 ({len(unassigned)})"
        )
        if not unassigned:
            lines.append("- *(All conversations organized)*" if is_en else "- *（全部已归类）*")
        else:
            for c in unassigned:
                lines.append(fmt_conv(c))
        lines.append("")

    if not matched_any:
        lines.append(
            f'No project matching "{project_name}" found.'
            if is_en
            else f"未找到名称包含「{project_name}」的项目。"
        )

    markdown_dir = "\n".join(lines).strip()
    return ok_result(markdown_dir, {"markdown": markdown_dir, "projectsCount": len(projects), "conversationsCount": len(conversations)})


@mcp.tool(
    name="list_conversations_by_keywords",
    title="Keyword Conversation Directory / 按标题关键字列出可跳转会话目录",
    description="Classify conversations by title keywords (custom rules, auto-clustering, built-in topics) and return clickable conversation:// jump links. / 按照会话标题关键字分类会话并返回可点击跳转目录。",
)
def list_conversations_by_keywords(
    only_unassigned: bool = False,
    include_archived: bool = False,
    lang: str = "",
) -> mcp_types.CallToolResult:
    data = build_workspace_payload(include_archived=include_archived)
    conv_map = {c["id"]: c for c in data["conversations"]}
    cats = data["unassignedTitleCategories"] if only_unassigned else data["titleCategories"]
    pref_lang = (lang or (data.get("preferences") or {}).get("language") or "zh").strip().lower()
    is_en = pref_lang.startswith("en")

    def fmt_conv(c: dict[str, Any]) -> str:
        ann = c.get("annotations") or {}
        st = c.get("state") or {}
        title = (ann.get("title") or st.get("summary") or c["id"][:8]).strip().replace("\n", " ")
        if len(title) > 64:
            title = title[:64] + "…"
        title = title.replace("[", "(").replace("]", ")") if is_en else title.replace("[", "【").replace("]", "】")
        return f"- [{title}](conversation://{c['id']})"

    if is_en:
        scope_label = "Unassigned Only" if only_unassigned else "All Conversations"
        lines: list[str] = [f"### Conversations by Title Keywords ({scope_label} · click to jump)", ""]
    else:
        scope_label = "仅未归类会话" if only_unassigned else "全部会话"
        lines = [f"### 按标题关键字分类目录（{scope_label} · 点击直达原会话）", ""]
    for cat in cats:
        cids = cat.get("conversationIds") or []
        if not cids and cat.get("source") != "rule":
            continue
        kws = cat.get("keywords") or []
        cat_name = (cat.get("nameEn") or cat["name"]) if is_en else cat["name"]
        kw_note = (
            (f" (keywords: {', '.join(kws[:4])})" if is_en else f"（关键词：{', '.join(kws[:4])}）")
            if kws
            else ""
        )
        lines.append(f"#### 🏷️ {cat_name} ({len(cids)}){kw_note}")
        if not cids:
            lines.append("- *(No matching conversations)*" if is_en else "- *（暂无匹配会话）*")
        else:
            for cid in cids:
                c = conv_map.get(cid)
                if c:
                    lines.append(fmt_conv(c))
        lines.append("")

    md = "\n".join(lines).strip()
    return ok_result(md, {"markdown": md, "categories": cats})


@mcp.tool(name="app_save_keyword_rule", meta=APP_ONLY_META)
def app_save_keyword_rule(
    name: str,
    keywords: list[str],
    color: str = "#2563eb",
    rule_id: str = "",
    auto_project_id: str = "",
) -> mcp_types.CallToolResult:
    trimmed = (name or "").strip()
    clean_kws = list(dict.fromkeys([str(k).strip() for k in (keywords or []) if str(k).strip()]))
    if not trimmed:
        raise ValueError("分类名称不能为空")
    if not clean_kws:
        raise ValueError("请至少填写一个关键字")
    store = load_store()
    rules = list(store.get("keywordRules") or [])
    auto_pid = (auto_project_id or "").strip()
    if rule_id:
        existing = next((r for r in rules if r.get("id") == rule_id), None)
        if existing:
            existing["name"] = trimmed
            existing["keywords"] = clean_kws
            existing["color"] = color or existing.get("color") or PROJECT_COLORS[0]
            existing["autoProjectId"] = auto_pid
        else:
            rules.append(
                {
                    "id": rule_id,
                    "name": trimmed,
                    "keywords": clean_kws,
                    "color": color or PROJECT_COLORS[len(rules) % len(PROJECT_COLORS)],
                    "autoProjectId": auto_pid,
                }
            )
    else:
        rules.append(
            {
                "id": f"rule_{secrets.token_hex(4)}",
                "name": trimmed,
                "keywords": clean_kws,
                "color": color or PROJECT_COLORS[len(rules) % len(PROJECT_COLORS)],
                "autoProjectId": auto_pid,
            }
        )
    store["keywordRules"] = rules
    save_store(store)
    return ok_result(f"已保存关键字分类「{trimmed}」", {"workspace": build_workspace_payload()})


@mcp.tool(name="app_delete_keyword_rule", meta=APP_ONLY_META)
def app_delete_keyword_rule(rule_id: str) -> mcp_types.CallToolResult:
    store = load_store()
    store["keywordRules"] = [r for r in (store.get("keywordRules") or []) if r.get("id") != rule_id]
    save_store(store)
    return ok_result("已删除关键字规则", {"workspace": build_workspace_payload()})


@mcp.tool(name="app_promote_category_to_project", meta=APP_ONLY_META)
def app_promote_category_to_project(
    name: str,
    color: str = "#2563eb",
    conversation_ids: list[str] | None = None,
) -> mcp_types.CallToolResult:
    return app_apply_suggestion(
        name=name,
        color=color,
        icon="layers",
        native_project_id="",
        conversation_ids=conversation_ids or [],
    )


@mcp.tool(name="app_get_workspace", meta=APP_ONLY_META)
def app_get_workspace(include_archived: bool = False) -> mcp_types.CallToolResult:
    data = build_workspace_payload(include_archived=include_archived)
    return ok_result("ok", data)


@mcp.tool(name="app_create_project", meta=APP_ONLY_META)
def app_create_project(
    name: str,
    description: str = "",
    color: str = "#2563eb",
    icon: str = "folder",
    workspace_path: str = "",
    system_hint: str = "",
    native_project_id: str = "",
) -> mcp_types.CallToolResult:
    trimmed = (name or "").strip()
    if not trimmed:
        raise ValueError("项目名称不能为空")
    store = load_store()
    now = utc_now()
    project = {
        "id": f"proj_{secrets.token_hex(6)}",
        "name": trimmed,
        "description": (description or "").strip(),
        "color": color or PROJECT_COLORS[len(store["projects"]) % len(PROJECT_COLORS)],
        "icon": icon if icon in PROJECT_ICONS else "folder",
        "workspacePath": (workspace_path or "").strip(),
        "nativeProjectId": (native_project_id or "").strip(),
        "systemHint": (system_hint or "").strip(),
        "notes": "",
        "pinnedFiles": [],
        "createdAt": now,
        "updatedAt": now,
    }
    store["projects"].append(project)
    save_store(store)
    return ok_result(f"已创建项目「{trimmed}」", {"project": project, "workspace": build_workspace_payload()})


@mcp.tool(name="app_update_project", meta=APP_ONLY_META)
def app_update_project(
    project_id: str,
    name: str | None = None,
    description: str | None = None,
    color: str | None = None,
    icon: str | None = None,
    workspace_path: str | None = None,
    system_hint: str | None = None,
    notes: str | None = None,
    pinned_files: list[str] | None = None,
) -> mcp_types.CallToolResult:
    store = load_store()
    target = next((p for p in store["projects"] if p["id"] == project_id), None)
    if not target:
        raise ValueError("项目不存在")
    if name is not None and name.strip():
        target["name"] = name.strip()
    if description is not None:
        target["description"] = description.strip()
    if color is not None:
        target["color"] = color
    if icon is not None and icon in PROJECT_ICONS:
        target["icon"] = icon
    if workspace_path is not None:
        target["workspacePath"] = workspace_path.strip()
    if system_hint is not None:
        target["systemHint"] = system_hint.strip()
    if notes is not None:
        target["notes"] = notes
    if pinned_files is not None:
        target["pinnedFiles"] = list(
            dict.fromkeys([str(fp).strip() for fp in pinned_files if str(fp).strip()])
        )
    target["updatedAt"] = utc_now()
    save_store(store)
    return ok_result(f"已更新项目「{target['name']}」", {"project": target, "workspace": build_workspace_payload()})


@mcp.tool(name="app_delete_project", meta=APP_ONLY_META)
def app_delete_project(project_id: str) -> mcp_types.CallToolResult:
    store = load_store()
    store["projects"] = [p for p in store["projects"] if p["id"] != project_id]
    affected = [cid for cid, pid in list(store["assignments"].items()) if pid == project_id]
    for cid in affected:
        store["assignments"].pop(cid, None)
    save_store(store)

    for cid in affected:
        try:
            call_ls_conversation_service(
                "UpdateConversation",
                {"conversationId": cid, "annotations": {"conversationGroupId": ""}},
            )
        except Exception:
            pass
    return ok_result("已删除项目", {"deleted": True, "workspace": build_workspace_payload()})


@mcp.tool(name="app_move_conversation", meta=APP_ONLY_META)
def app_move_conversation(conversation_id: str, project_id: str = "") -> mcp_types.CallToolResult:
    store = load_store()
    pid = (project_id or "").strip()
    if pid:
        store["assignments"][conversation_id] = pid
    else:
        store["assignments"].pop(conversation_id, None)
    save_store(store)

    try:
        call_ls_conversation_service(
            "UpdateConversation",
            {"conversationId": conversation_id, "annotations": {"conversationGroupId": pid}},
        )
    except Exception:
        pass
    return ok_result("已移动会话", {"ok": True, "workspace": build_workspace_payload()})


@mcp.tool(name="app_update_conversation", meta=APP_ONLY_META)
def app_update_conversation(
    conversation_id: str,
    title: str | None = None,
    pinned: bool | None = None,
    starred: bool | None = None,
    archived: bool | None = None,
    tags: list[str] | None = None,
    include_archived: bool = False,
) -> mcp_types.CallToolResult:
    annotations: dict[str, Any] = {}
    if title is not None:
        annotations["title"] = title
    if pinned is not None:
        annotations["pinned"] = bool(pinned)
    if starred is not None:
        annotations["starred"] = bool(starred)
    if archived is not None:
        annotations["archived"] = bool(archived)
    if tags is not None:
        annotations["tags"] = tags
    if annotations:
        call_ls_conversation_service(
            "UpdateConversation",
            {"conversationId": conversation_id, "annotations": annotations},
        )
    return ok_result(
        "已更新会话",
        {"ok": True, "workspace": build_workspace_payload(include_archived=include_archived)},
    )


@mcp.tool(name="app_delete_conversation", meta=APP_ONLY_META)
def app_delete_conversation(
    conversation_id: str,
    include_archived: bool = False,
) -> mcp_types.CallToolResult:
    store = load_store()
    store["assignments"].pop(conversation_id, None)
    save_store(store)
    call_ls_conversation_service("DeleteConversation", {"conversationId": conversation_id})
    return ok_result(
        "已删除会话",
        {"deleted": True, "workspace": build_workspace_payload(include_archived=include_archived)},
    )


@mcp.tool(name="app_batch_conversations", meta=APP_ONLY_META)
def app_batch_conversations(
    conversation_ids: list[str],
    action: str,
    project_id: str = "",
    include_archived: bool = False,
) -> mcp_types.CallToolResult:
    cids = [str(cid).strip() for cid in (conversation_ids or []) if str(cid).strip()]
    if not cids:
        raise ValueError("未选择任何会话")
    act = (action or "").strip().lower()
    store = load_store()
    done = 0
    errors: list[str] = []

    if act == "move":
        pid = (project_id or "").strip()
        for cid in cids:
            if pid:
                store["assignments"][cid] = pid
            else:
                store["assignments"].pop(cid, None)
        save_store(store)
        for cid in cids:
            try:
                call_ls_conversation_service(
                    "UpdateConversation",
                    {"conversationId": cid, "annotations": {"conversationGroupId": pid}},
                )
            except Exception:
                pass
            done += 1
    elif act in ("archive", "unarchive"):
        flag = act == "archive"
        for cid in cids:
            try:
                call_ls_conversation_service(
                    "UpdateConversation",
                    {"conversationId": cid, "annotations": {"archived": flag}},
                )
                done += 1
            except Exception as exc:
                errors.append(f"{cid[:8]}: {exc}")
    elif act == "delete":
        for cid in cids:
            try:
                call_ls_conversation_service("DeleteConversation", {"conversationId": cid})
                store["assignments"].pop(cid, None)
                done += 1
            except Exception as exc:
                errors.append(f"{cid[:8]}: {exc}")
        save_store(store)
    else:
        raise ValueError(f"不支持的批量操作: {action}")

    return ok_result(
        f"批量处理完成 ({done}/{len(cids)})",
        {
            "done": done,
            "total": len(cids),
            "errors": errors,
            "workspace": build_workspace_payload(include_archived=include_archived),
        },
    )


@mcp.tool(name="app_fulltext_search", meta=APP_ONLY_META)
def app_fulltext_search(
    query: str,
    project_id: str = "",
    include_archived: bool = False,
    limit: int = 30,
) -> mcp_types.CallToolResult:
    ws = build_workspace_payload(include_archived=include_archived)
    results = search_transcripts_fulltext(
        ws["conversations"],
        query=query,
        project_id=project_id,
        limit=limit,
    )
    return ok_result(
        f"全文检索「{query}」命中 {len(results)} 个会话",
        {"query": query, "results": results},
    )


@mcp.tool(name="app_read_artifact", meta=APP_ONLY_META)
def app_read_artifact(conversation_id: str, filename: str) -> mcp_types.CallToolResult:
    if not is_safe_conv_id(conversation_id):
        raise ValueError("无效的会话 ID")
    if not filename or "/" in filename or "\\" in filename or filename.startswith("."):
        raise ValueError("无效的文件名")
    target = BRAIN_DIR / conversation_id / filename
    if not target.exists() or not target.is_file():
        raise ValueError("产物文件不存在")
    content = target.read_text("utf-8", errors="replace")[:200000]
    return ok_result(
        f"已读取产物 {filename}",
        {"name": filename, "path": str(target), "content": content},
    )


@mcp.tool(name="app_create_conversation", meta=APP_ONLY_META)
def app_create_conversation(
    prompt: str,
    model: str = "gemini-4-neon-high",
    title: str = "",
    project_id: str = "",
) -> mcp_types.CallToolResult:
    store = load_store()
    proj = next((p for p in store["projects"] if p["id"] == project_id), None) if project_id else None

    final_prompt = (prompt or "").strip()
    if proj and proj.get("systemHint") and final_prompt:
        ws_note = f" | 路径: {proj['workspacePath']}" if proj.get("workspacePath") else ""
        final_prompt = f"[项目上下文: {proj['name']}{ws_note}]\n{proj['systemHint']}\n\n---\n{final_prompt}"

    payload: dict[str, Any] = {"model": model or "gemini-4-neon-high"}
    if title.strip():
        payload["title"] = title.strip()
    if final_prompt:
        payload["prompt"] = [{"text": final_prompt}]
    if proj:
        payload["tags"] = [proj["name"]]
        if proj.get("nativeProjectId"):
            payload["projectId"] = proj["nativeProjectId"]

    created = call_ls_conversation_service("CreateConversation", payload)
    conv = created.get("conversation") or created
    cid = conv.get("id")
    if cid and proj:
        store["assignments"][cid] = proj["id"]
        save_store(store)
        try:
            call_ls_conversation_service(
                "UpdateConversation",
                {
                    "conversationId": cid,
                    "annotations": {"conversationGroupId": proj["id"], "tags": [proj["name"]]},
                },
            )
        except Exception:
            pass
    return ok_result(
        "已使用月会员额度在 Antigravity 中创建新会话",
        {"conversation": conv, "workspace": build_workspace_payload()},
    )


@mcp.tool(name="app_apply_suggestion", meta=APP_ONLY_META)
def app_apply_suggestion(
    name: str,
    color: str = "#2563eb",
    icon: str = "layers",
    native_project_id: str = "",
    conversation_ids: list[str] | None = None,
) -> mcp_types.CallToolResult:
    cids = conversation_ids or []
    res = app_create_project(
        name=name,
        description=f"智能归类创建的项目（包含 {len(cids)} 个会话）",
        color=color,
        icon=icon,
        native_project_id=native_project_id,
    )
    proj = (res.structured_content or {}).get("project")
    if proj:
        store = load_store()
        for cid in cids:
            store["assignments"][cid] = proj["id"]
        save_store(store)
        for cid in cids:
            try:
                call_ls_conversation_service(
                    "UpdateConversation",
                    {"conversationId": cid, "annotations": {"conversationGroupId": proj["id"]}},
                )
            except Exception:
                pass
    return ok_result(
        f"已创建项目「{name}」并归类 {len(cids)} 个会话",
        {"project": proj, "workspace": build_workspace_payload()},
    )


@mcp.tool(name="app_copy_to_clipboard", meta=APP_ONLY_META)
def app_copy_to_clipboard(text: str) -> mcp_types.CallToolResult:
    content = str(text or "")
    if not content:
        raise ValueError("复制内容不能为空")
    env = dict(os.environ)
    env["LANG"] = "en_US.UTF-8"
    env["LC_ALL"] = "en_US.UTF-8"

    if sys.platform == "win32":
        win_candidates: list[tuple[list[str], bytes]] = [
            (
                [
                    "powershell",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "[Console]::InputEncoding = [System.Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())",
                ],
                content.encode("utf-8"),
            ),
            (["clip.exe"], content.encode("utf-16le")),
        ]
        last_err = ""
        for cmd, payload in win_candidates:
            try:
                proc = subprocess.run(cmd, input=payload, check=False)
                if proc.returncode == 0:
                    return ok_result("已写入系统剪贴板", {"copied": True})
                last_err = f"{cmd[0]} exit {proc.returncode}"
            except FileNotFoundError:
                continue
        raise RuntimeError(f"Windows 剪贴板写入失败 ({last_err or '未找到 powershell/clip.exe'})")

    candidates = [
        ["/usr/bin/pbcopy"],
        ["wl-copy"],
        ["xclip", "-selection", "clipboard"],
        ["xsel", "--clipboard", "--input"],
    ]
    last_err = ""
    for cmd in candidates:
        try:
            proc = subprocess.run(
                cmd,
                input=content.encode("utf-8"),
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                check=False,
            )
            if proc.returncode == 0:
                return ok_result("已写入系统剪贴板", {"copied": True})
            last_err = f"{cmd[0]} exit {proc.returncode}"
        except FileNotFoundError:
            continue
    raise RuntimeError(f"系统剪贴板写入失败 ({last_err or '未找到 pbcopy/wl-copy/xclip'})")


@mcp.tool(name="app_read_local_file", meta=APP_ONLY_META)
def app_read_local_file(path: str, max_bytes: int = 250000) -> mcp_types.CallToolResult:
    raw = (path or "").strip()
    if not raw:
        raise ValueError("文件路径不能为空")
    target = Path(raw).expanduser()
    try:
        resolved = target.resolve()
    except OSError:
        resolved = target

    if not resolved.exists():
        raise ValueError(f"文件或目录不存在: {resolved}")

    try:
        st = resolved.stat()
    except OSError as exc:
        raise ValueError(f"无法读取路径信息: {exc}") from exc

    updated_at = datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat().replace("+00:00", "Z")
    parent_path = str(resolved.parent) if resolved.parent != resolved else ""

    if resolved.is_dir():
        entries: list[dict[str, Any]] = []
        try:
            raw_children = list(resolved.iterdir())
        except OSError as exc:
            raise ValueError(f"无法读取目录内容: {exc}") from exc

        def sort_key(p: Path) -> tuple[int, int, str]:
            try:
                is_d = 0 if p.is_dir() else 1
            except OSError:
                is_d = 1
            is_hidden = 1 if p.name.startswith(".") else 0
            return (is_d, is_hidden, p.name.lower())

        raw_children.sort(key=sort_key)
        truncated = len(raw_children) > 300
        for child in raw_children[:300]:
            try:
                cst = child.stat()
                entries.append(
                    {
                        "name": child.name,
                        "path": str(child),
                        "isDir": child.is_dir(),
                        "size": 0 if child.is_dir() else cst.st_size,
                        "updatedAt": datetime.fromtimestamp(cst.st_mtime, tz=timezone.utc)
                        .isoformat()
                        .replace("+00:00", "Z"),
                    }
                )
            except OSError:
                continue
        return ok_result(
            f"已读取目录 {resolved.name or str(resolved)}",
            {
                "kind": "directory",
                "name": resolved.name or str(resolved),
                "path": str(resolved),
                "parentPath": parent_path,
                "updatedAt": updated_at,
                "entries": entries,
                "entriesTruncated": truncated,
            },
        )

    ext = resolved.suffix.lower()
    image_exts = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".bmp"}
    if ext in image_exts and st.st_size <= 5 * 1024 * 1024:
        mime, _ = mimetypes.guess_type(str(resolved))
        mime = mime or ("image/svg+xml" if ext == ".svg" else "application/octet-stream")
        raw_bytes = resolved.read_bytes()
        data_url = f"data:{mime};base64,{base64.b64encode(raw_bytes).decode('ascii')}"
        return ok_result(
            f"已读取图片 {resolved.name}",
            {
                "kind": "image",
                "name": resolved.name,
                "path": str(resolved),
                "parentPath": parent_path,
                "size": st.st_size,
                "updatedAt": updated_at,
                "extension": ext,
                "mimeType": mime,
                "dataUrl": data_url,
            },
        )

    limit = max(1024, min(int(max_bytes or 250000), 500000))
    try:
        with resolved.open("rb") as f:
            chunk = f.read(limit + 1)
    except OSError as exc:
        raise ValueError(f"无法读取文件内容: {exc}") from exc

    is_truncated = len(chunk) > limit
    if is_truncated:
        chunk = chunk[:limit]

    # Heuristic binary detection (NUL byte in first 8KB)
    if b"\x00" in chunk[:8192]:
        return ok_result(
            f"检测到二进制文件 {resolved.name}",
            {
                "kind": "binary",
                "name": resolved.name,
                "path": str(resolved),
                "parentPath": parent_path,
                "size": st.st_size,
                "updatedAt": updated_at,
                "extension": ext,
            },
        )

    content = chunk.decode("utf-8", errors="replace")
    return ok_result(
        f"已读取文件 {resolved.name}",
        {
            "kind": "text",
            "name": resolved.name,
            "path": str(resolved),
            "parentPath": parent_path,
            "size": st.st_size,
            "updatedAt": updated_at,
            "extension": ext,
            "isMarkdown": ext in (".md", ".mdx", ".markdown"),
            "content": content,
            "lineCount": content.count("\n") + (1 if content else 0),
            "truncated": is_truncated,
        },
    )


@mcp.tool(name="app_open_local_file", meta=APP_ONLY_META)
def app_open_local_file(path: str, reveal: bool = False) -> mcp_types.CallToolResult:
    raw = (path or "").strip()
    if not raw:
        raise ValueError("文件路径不能为空")
    target = Path(raw).expanduser()
    try:
        resolved = target.resolve()
    except OSError:
        resolved = target
    if not resolved.exists():
        raise ValueError(f"文件或目录不存在: {resolved}")

    if sys.platform == "darwin":
        cmd = ["/usr/bin/open", "-R", str(resolved)] if reveal else ["/usr/bin/open", str(resolved)]
        proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=False)
        if proc.returncode != 0:
            err = proc.stderr.decode("utf-8", errors="ignore").strip()
            raise RuntimeError(f"系统打开失败: {err or proc.returncode}")
    elif sys.platform == "win32":
        if reveal:
            subprocess.Popen(
                ["explorer", f"/select,{resolved}"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        else:
            os.startfile(str(resolved))  # type: ignore[attr-defined]
    else:
        open_target = str(resolved.parent if reveal and resolved.is_file() else resolved)
        proc = subprocess.run(["xdg-open", open_target], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=False)
        if proc.returncode != 0:
            raise RuntimeError(f"系统打开失败 (exit {proc.returncode})")

    return ok_result(f"已使用系统应用打开 {resolved.name}", {"opened": True, "path": str(resolved)})


@mcp.tool(name="app_set_preferences", meta=APP_ONLY_META)
def app_set_preferences(
    font_size: str | None = None,
    language: str | None = None,
) -> mcp_types.CallToolResult:
    valid_sizes = {"sm", "md", "lg", "xl"}
    valid_langs = {"zh", "en"}
    store = load_store()
    prefs = dict(store.get("preferences") or {"fontSize": "md"})
    if font_size is not None:
        prefs["fontSize"] = font_size if font_size in valid_sizes else "md"
    if language is not None:
        clean_lang = language.strip().lower()
        if clean_lang in valid_langs:
            prefs["language"] = clean_lang
    store["preferences"] = prefs
    save_store(store)
    return ok_result("Preferences updated", {"preferences": prefs})


@mcp.tool(name="app_save_connection", meta=APP_ONLY_META)
def app_save_connection(ls_address: str, csrf_token: str) -> mcp_types.CallToolResult:
    save_connection_credentials(ls_address, csrf_token)
    ws = build_workspace_payload()
    if not ws["connected"]:
        raise RuntimeError(ws.get("error") or "连接测试失败，请检查地址与 CSRF Token")
    return ok_result("连接成功并已实时同步", {"workspace": ws})


def _is_truthy_arg(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, str):
        return val.strip().strip('"').lower() in ("true", "1", "yes")
    return bool(val)


def detect_waiting_for_user(conversation_id: str, run_state: str) -> dict[str, Any]:
    """High-precision detection of genuine user-input / approval waits.

    Avoids false positives in Turbo mode, long LLM thinking turns, subagents,
    or slow shell/web commands by ONLY alerting on explicit waiting signals:
    1. runState or step status explicitly indicates WAIT / INPUT / APPROVAL / PENDING.
    2. An unanswered interactive tool call (`ask_question`, `ask_user`, `request_user_input`)
       or artifact creation with `RequestFeedback=true`.
    3. An unanswered privileged action that commonly prompts even in fast modes:
       - `run_command` with `BypassSandbox=true` idle >= 8s
       - `write_file` / `edit_file` (local disk I/O normally <50ms) idle >= 8s
    """
    idle_res = {
        "waiting": False,
        "kind": "",
        "toolName": "",
        "message": "",
        "messageEn": "",
        "secondsIdle": 0,
    }
    rs_upper = str(run_state or "").upper()
    if any(tok in rs_upper for tok in ("WAIT", "INPUT", "APPROV")):
        return {
            "waiting": True,
            "kind": "approval",
            "toolName": run_state,
            "message": "该会话当前处于等待用户确认/输入状态，请切回 Antigravity 原生会话进行操作，避免一直等待。",
            "messageEn": "This conversation is waiting for your input or approval. Please switch to the native Antigravity window to proceed.",
            "secondsIdle": 0,
        }
    if rs_upper != "RUN_STATE_RUNNING" or not is_safe_conv_id(conversation_id):
        return idle_res

    tpath = BRAIN_DIR / conversation_id / ".system_generated" / "logs" / "transcript.jsonl"
    if not tpath.exists():
        return idle_res

    try:
        st = tpath.stat()
        now_ts = datetime.now(timezone.utc).timestamp()
        seconds_idle = max(0, int(now_ts - st.st_mtime))
        lines = [ln.strip() for ln in tpath.read_text("utf-8", errors="ignore").splitlines() if ln.strip()]
    except Exception:
        return idle_res

    if not lines:
        return idle_res

    tail_steps: list[dict[str, Any]] = []
    for ln in lines[-16:]:
        try:
            tail_steps.append(json.loads(ln))
        except Exception:
            continue

    if not tail_steps:
        return idle_res

    last = tail_steps[-1]
    last_status = str(last.get("status") or "").upper()
    last_type = str(last.get("type") or "")

    if "WAIT" in last_status or "PENDING" in last_status:
        return {
            "waiting": True,
            "kind": "approval",
            "toolName": last_type,
            "message": "该会话状态显示正在等待用户确认，请前往 Antigravity 原生会话继续操作。",
            "messageEn": "This conversation step is pending confirmation. Please switch to the native Antigravity window.",
            "secondsIdle": seconds_idle,
        }

    # Find the latest PLANNER_RESPONSE within the CURRENT turn (stop at USER_INPUT)
    last_planner_idx = -1
    for i in range(len(tail_steps) - 1, -1, -1):
        st_type = tail_steps[i].get("type")
        if st_type == "USER_INPUT":
            break
        if st_type == "PLANNER_RESPONSE":
            last_planner_idx = i
            break

    if last_planner_idx != -1:
        planner = tail_steps[last_planner_idx]
        tcs = [tc for tc in (planner.get("tool_calls") or []) if isinstance(tc, dict)]
        if tcs:
            generic_after = sum(
                1 for s in tail_steps[last_planner_idx + 1 :] if s.get("type") == "GENERIC"
            )
            if generic_after < len(tcs):
                # 1. Guaranteed interactive user-input tools (even in Turbo mode)
                for tc in tcs:
                    tname = str(tc.get("name") or "")
                    args = tc.get("args") or tc.get("arguments") or {}
                    if tname in ("ask_question", "ask_user", "request_user_input"):
                        return {
                            "waiting": True,
                            "kind": "question",
                            "toolName": tname,
                            "message": "该会话正在等待你回答提问（ask_question），请切回 Antigravity 原生会话操作，避免一直等待。",
                            "messageEn": "This conversation is waiting for your answer (ask_question). Please switch to the native Antigravity window.",
                            "secondsIdle": seconds_idle,
                        }
                    if tname in ("write_file", "edit_file") and isinstance(args, dict):
                        meta = args.get("ArtifactMetadata") or {}
                        if isinstance(meta, dict) and _is_truthy_arg(meta.get("RequestFeedback")):
                            return {
                                "waiting": True,
                                "kind": "approval",
                                "toolName": tname,
                                "message": "该会话生成了需要你审阅确认的计划/产物（RequestFeedback），请前往 Antigravity 原生会话点击确认继续。",
                                "messageEn": "This conversation generated an artifact awaiting your review (RequestFeedback). Please switch to the native Antigravity window to proceed.",
                                "secondsIdle": seconds_idle,
                            }
                        if isinstance(meta, str) and "requestfeedback" in meta.lower() and "true" in meta.lower():
                            return {
                                "waiting": True,
                                "kind": "approval",
                                "toolName": tname,
                                "message": "该会话生成了需要你审阅确认的计划/产物，请前往 Antigravity 原生会话点击确认继续。",
                                "messageEn": "This conversation generated an artifact awaiting your review. Please switch to the native Antigravity window to proceed.",
                                "secondsIdle": seconds_idle,
                            }

                # 2. High-confidence approval prompts (only when idle >= 8s)
                if seconds_idle >= 8:
                    for tc in tcs:
                        tname = str(tc.get("name") or "")
                        args = tc.get("args") or tc.get("arguments") or {}
                        if tname == "run_command" and isinstance(args, dict) and _is_truthy_arg(args.get("BypassSandbox")):
                            return {
                                "waiting": True,
                                "kind": "approval",
                                "toolName": "run_command (BypassSandbox)",
                                "message": f"该会话发起了沙箱外命令并已停顿 {seconds_idle} 秒，可能正在等待你在 Antigravity 原生会话中点击允许。",
                                "messageEn": f"An unsandboxed command (BypassSandbox) has been paused for {seconds_idle}s and may be awaiting your approval in the native Antigravity window.",
                                "secondsIdle": seconds_idle,
                            }
                        if tname in ("write_file", "edit_file"):
                            return {
                                "waiting": True,
                                "kind": "approval",
                                "toolName": tname,
                                "message": f"该会话的文件写入操作（{tname}）已停顿 {seconds_idle} 秒，可能正在等待你在 Antigravity 原生会话中确认权限。",
                                "messageEn": f"A file write operation ({tname}) has been paused for {seconds_idle}s and may be awaiting permission in the native Antigravity window.",
                                "secondsIdle": seconds_idle,
                            }

    return idle_res


@mcp.tool(name="app_get_conversation_detail", meta=APP_ONLY_META)
def app_get_conversation_detail(conversation_id: str) -> mcp_types.CallToolResult:
    conv = None
    try:
        raw_conv = call_ls_conversation_service("GetConversation", {"conversationId": conversation_id})
        if isinstance(raw_conv, dict):
            conv = raw_conv.get("conversation") or raw_conv
    except Exception:
        pass
    messages = read_transcript_preview(conversation_id, limit=300)
    artifacts = list_conversation_artifacts(conversation_id)
    run_state = ((conv or {}).get("state") or {}).get("runState") or "RUN_STATE_IDLE"
    waiting = detect_waiting_for_user(conversation_id, run_state)
    return ok_result(
        "ok",
        {
            "conversation": conv,
            "runState": run_state,
            "waitingForUser": waiting,
            "messages": messages,
            "artifacts": artifacts,
        },
    )


if __name__ == "__main__":
    mcp.run(transport="stdio")
