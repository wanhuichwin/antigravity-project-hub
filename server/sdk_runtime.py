#!/usr/bin/env python3
"""
Antigravity Projects UI - Standalone Python SDK Runtime
Provides multi-turn same-session streaming chat, ThinkingLevel depth control,
in-browser tool/command approval hooks, and in-browser ask_question interaction hooks.
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import uuid
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
import uvicorn

from google.antigravity import (
    Agent,
    CapabilitiesConfig,
    GeminiAPIEndpoint,
    GeminiModelOptions,
    LocalAgentConfig,
    LocalOpenAIAgentConfig,
    ModelTarget,
    ModelType,
    ThinkingLevel,
    VertexEndpoint,
    types as ga_types,
)
from google.antigravity.hooks import hooks as ga_hooks, policy as ga_policy

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
SDK_CONFIG_FILE = DATA_DIR / "sdk_config.json"
SESSIONS_DIR = DATA_DIR / "sdk_sessions"
SDK_PORT = int(os.environ.get("SDK_PORT", "3848"))

DEFAULT_SDK_CONFIG: dict[str, Any] = {
    "provider": "gemini",  # gemini | vertex | openai_compat
    "apiKey": "",
    "baseUrl": "",
    "vertexProject": "",
    "vertexLocation": "us-central1",
    "approvalPolicy": "safe_defaults",  # safe_defaults | confirm_run_command | allow_all
    "preferChinese": True,
}

DEPTH_TO_THINKING_LEVEL: dict[str, ThinkingLevel] = {
    "minimal": ThinkingLevel.MINIMAL,
    "low": ThinkingLevel.LOW,
    "medium": ThinkingLevel.MEDIUM,
    "high": ThinkingLevel.HIGH,
    "xhigh": ThinkingLevel.EXTRA_HIGH,
    "max": ThinkingLevel.EXTRA_HIGH,
}

ALIAS_TO_BASE_MODEL: dict[str, tuple[str, ThinkingLevel | None]] = {
    "pro": ("gemini-4-neon", ThinkingLevel.HIGH),
    "flash": ("gemini-4-hydrogen", ThinkingLevel.MEDIUM),
    "flash_lite": ("gemini-helium", ThinkingLevel.LOW),
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SESSIONS_DIR.mkdir(parents=True, exist_ok=True)


def load_sdk_config() -> dict[str, Any]:
    ensure_dirs()
    cfg = dict(DEFAULT_SDK_CONFIG)
    if SDK_CONFIG_FILE.exists():
        try:
            saved = json.loads(SDK_CONFIG_FILE.read_text("utf-8"))
            if isinstance(saved, dict):
                cfg.update(saved)
        except Exception:
            pass
    # Fall back to environment variables if not explicitly saved
    if not cfg.get("apiKey"):
        cfg["apiKey"] = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or ""
    if not cfg.get("vertexProject"):
        cfg["vertexProject"] = os.environ.get("GOOGLE_CLOUD_PROJECT") or ""
    if not cfg.get("vertexLocation"):
        cfg["vertexLocation"] = os.environ.get("GOOGLE_CLOUD_LOCATION") or "us-central1"
    return cfg


def save_sdk_config(patch: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    current = load_sdk_config()
    for key in (
        "provider",
        "apiKey",
        "baseUrl",
        "vertexProject",
        "vertexLocation",
        "approvalPolicy",
        "preferChinese",
    ):
        if key in patch and patch[key] is not None:
            # Keep existing apiKey if empty sentinel "***" sent
            if key == "apiKey" and patch[key] == "__KEEP__":
                continue
            current[key] = patch[key]
    tmp = SDK_CONFIG_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(current, ensure_ascii=False, indent=2), "utf-8")
    tmp.replace(SDK_CONFIG_FILE)
    return current


def is_sdk_configured(cfg: dict[str, Any]) -> tuple[bool, str | None]:
    provider = cfg.get("provider", "gemini")
    if provider == "gemini":
        if cfg.get("apiKey") or cfg.get("baseUrl"):
            return True, None
        return False, "请先在「设置 → SDK 独立引擎」中配置 Gemini API Key（或设置环境变量 GEMINI_API_KEY）"
    if provider == "vertex":
        if (cfg.get("vertexProject") and cfg.get("vertexLocation")) or cfg.get("apiKey") or cfg.get("baseUrl"):
            return True, None
        return False, "Vertex AI 模式需要配置 Project + Location 或 Express API Key"
    if provider == "openai_compat":
        if cfg.get("baseUrl"):
            return True, None
        return False, "OpenAI 兼容模式需要配置 Base URL"
    return False, f"未知的 Provider: {provider}"


def parse_model_and_thinking(model_id: str | None) -> tuple[str, ThinkingLevel | None]:
    raw = (model_id or "gemini-4-neon-high").strip()
    if raw in ALIAS_TO_BASE_MODEL:
        return ALIAS_TO_BASE_MODEL[raw]
    for suffix, level in DEPTH_TO_THINKING_LEVEL.items():
        token = f"-{suffix}"
        if raw.endswith(token) and len(raw) > len(token):
            return raw[: -len(token)], level
    return raw, ThinkingLevel.HIGH


def serialize_safe(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): serialize_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [serialize_safe(v) for v in value]
    if hasattr(value, "model_dump"):
        try:
            return serialize_safe(value.model_dump())
        except Exception:
            pass
    return str(value)


def session_dir(session_id: str) -> Path:
    if not session_id or "/" in session_id or "\\" in session_id or ".." in session_id:
        raise ValueError("Invalid session_id")
    return SESSIONS_DIR / session_id


def session_meta_path(session_id: str) -> Path:
    return session_dir(session_id) / "meta.json"


def load_session_meta(session_id: str) -> dict[str, Any] | None:
    p = session_meta_path(session_id)
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text("utf-8"))
    except Exception:
        return None


def save_session_meta(meta: dict[str, Any]) -> None:
    sdir = session_dir(meta["id"])
    sdir.mkdir(parents=True, exist_ok=True)
    p = session_meta_path(meta["id"])
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(meta, ensure_ascii=False, indent=2), "utf-8")
    tmp.replace(p)


def list_all_sessions(include_archived: bool = False) -> list[dict[str, Any]]:
    ensure_dirs()
    out: list[dict[str, Any]] = []
    for entry in SESSIONS_DIR.iterdir():
        if not entry.is_dir():
            continue
        meta = load_session_meta(entry.name)
        if not meta:
            continue
        if not include_archived and meta.get("archived"):
            continue
        out.append(meta)
    out.sort(key=lambda x: x.get("updatedAt", ""), reverse=True)
    return out


def meta_to_conversation(meta: dict[str, Any], is_running: bool = False) -> dict[str, Any]:
    msgs = meta.get("messages") or []
    first_user = next((m.get("content", "") for m in msgs if m.get("role") == "user"), "")
    return {
        "id": meta["id"],
        "engine": "sdk",
        "model": meta.get("model", "gemini-4-neon-high"),
        "workspacePath": meta.get("workspacePath", ""),
        "approvalPolicy": meta.get("approvalPolicy", ""),
        "metadata": {
            "createTime": meta.get("createdAt"),
            "projectId": "sdk-standalone",
            "rootConversationId": meta["id"],
            "tags": meta.get("tags") or [],
        },
        "annotations": {
            "title": meta.get("title") or (first_user[:44] if first_user else "新 SDK 会话"),
            "tags": meta.get("tags") or [],
            "archived": bool(meta.get("archived", False)),
            "pinned": bool(meta.get("pinned", False)),
            "starred": bool(meta.get("starred", False)),
            "conversationGroupId": meta.get("uiProjectId") or "",
        },
        "state": {
            "summary": first_user[:240],
            "runState": "RUN_STATE_RUNNING" if is_running else "RUN_STATE_IDLE",
            "updateTime": meta.get("updatedAt") or meta.get("createdAt"),
        },
        "uiProjectId": meta.get("uiProjectId") or None,
    }


@dataclass
class PendingApproval:
    request_id: str
    session_id: str
    tool_name: str
    args: dict[str, Any]
    reason: str
    future: asyncio.Future[bool]
    created_at: str = field(default_factory=utc_now)


@dataclass
class PendingQuestion:
    request_id: str
    session_id: str
    questions: list[dict[str, Any]]
    future: asyncio.Future[ga_hooks.QuestionHookResult]
    created_at: str = field(default_factory=utc_now)


@dataclass
class LiveSessionRuntime:
    session_id: str
    agent: Agent
    model_key: str
    config_fingerprint: str
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    event_queue: asyncio.Queue[dict[str, Any]] | None = None
    running: bool = False
    current_response: Any = None


class SdkRuntimeManager:
    def __init__(self) -> None:
        self.sessions: dict[str, LiveSessionRuntime] = {}
        self.pending_approvals: dict[str, PendingApproval] = {}
        self.pending_questions: dict[str, PendingQuestion] = {}

    def _emit(self, session_id: str, event_type: str, data: dict[str, Any]) -> None:
        rt = self.sessions.get(session_id)
        if rt and rt.event_queue is not None:
            rt.event_queue.put_nowait({"event": event_type, "data": data})

    def _build_agent_config(
        self,
        meta: dict[str, Any],
        sdk_cfg: dict[str, Any],
    ) -> tuple[Any, str]:
        session_id = meta["id"]
        model_id = meta.get("model") or "gemini-4-neon-high"
        base_model, thinking_level = parse_model_and_thinking(model_id)
        provider = sdk_cfg.get("provider", "gemini")
        approval_policy = meta.get("approvalPolicy") or sdk_cfg.get("approvalPolicy") or "safe_defaults"
        prefer_chinese = bool(sdk_cfg.get("preferChinese", True))

        async def browser_ask_user_handler(
            tool_call: ga_types.ToolCall, reason: str | None = None
        ) -> bool:
            req_id = f"apr_{uuid.uuid4().hex[:10]}"
            loop = asyncio.get_running_loop()
            fut: asyncio.Future[bool] = loop.create_future()
            tool_name = (
                tool_call.name.value
                if hasattr(tool_call.name, "value")
                else str(tool_call.name)
            )
            args = serialize_safe(tool_call.args or {})
            pending = PendingApproval(
                request_id=req_id,
                session_id=session_id,
                tool_name=tool_name,
                args=args,
                reason=reason or f"请求执行工具 {tool_name}",
                future=fut,
            )
            self.pending_approvals[req_id] = pending
            self._emit(
                session_id,
                "approval_required",
                {
                    "requestId": req_id,
                    "sessionId": session_id,
                    "toolName": tool_name,
                    "args": args,
                    "reason": pending.reason,
                    "createdAt": pending.created_at,
                },
            )
            try:
                approved = await fut
                self._emit(
                    session_id,
                    "approval_resolved",
                    {"requestId": req_id, "allow": bool(approved)},
                )
                return bool(approved)
            except asyncio.CancelledError:
                self._emit(
                    session_id,
                    "approval_resolved",
                    {"requestId": req_id, "allow": False, "cancelled": True},
                )
                return False
            finally:
                self.pending_approvals.pop(req_id, None)

        @ga_hooks.on_interaction
        async def browser_interaction_hook(
            spec: ga_hooks.AskQuestionInteractionSpec,
        ) -> ga_hooks.QuestionHookResult:
            req_id = f"qst_{uuid.uuid4().hex[:10]}"
            loop = asyncio.get_running_loop()
            fut: asyncio.Future[ga_hooks.QuestionHookResult] = loop.create_future()
            serialized_questions = []
            for q in spec.questions:
                serialized_questions.append(
                    {
                        "question": q.question,
                        "isMultiSelect": bool(q.is_multi_select),
                        "options": [
                            {"id": opt.id, "text": opt.text} for opt in (q.options or [])
                        ],
                    }
                )
            pending = PendingQuestion(
                request_id=req_id,
                session_id=session_id,
                questions=serialized_questions,
                future=fut,
            )
            self.pending_questions[req_id] = pending
            self._emit(
                session_id,
                "question_required",
                {
                    "requestId": req_id,
                    "sessionId": session_id,
                    "questions": serialized_questions,
                    "createdAt": pending.created_at,
                },
            )
            try:
                res = await fut
                self._emit(
                    session_id,
                    "question_resolved",
                    {"requestId": req_id, "cancelled": bool(res.cancelled)},
                )
                return res
            except asyncio.CancelledError:
                return ga_hooks.QuestionHookResult(responses=[], cancelled=True)
            finally:
                self.pending_questions.pop(req_id, None)

        if approval_policy == "allow_all":
            policies = [ga_policy.allow_all()]
        elif approval_policy == "confirm_run_command":
            policies = ga_policy.confirm_run_command(handler=browser_ask_user_handler)
        else:
            policies = ga_policy.safe_defaults(handler=browser_ask_user_handler)

        workspaces: list[str] = []
        ws_path = (meta.get("workspacePath") or "").strip()
        if ws_path and os.path.isdir(ws_path):
            workspaces = [ws_path]
        else:
            workspaces = [str(ROOT_DIR)]

        instruction_parts: list[str] = []
        if prefer_chinese:
            instruction_parts.append(
                "请优先使用简体中文进行回复与思考说明（代码、命令和专有名词保持原样）。"
            )
        if meta.get("systemHint"):
            instruction_parts.append(str(meta["systemHint"]).strip())
        system_instructions = "\n\n".join(instruction_parts) if instruction_parts else None

        harness_save_dir = str(session_dir(session_id) / "harness")
        Path(harness_save_dir).mkdir(parents=True, exist_ok=True)

        capabilities = CapabilitiesConfig()

        fingerprint = json.dumps(
            {
                "provider": provider,
                "model": model_id,
                "apiKeyHash": hash(sdk_cfg.get("apiKey", "")),
                "baseUrl": sdk_cfg.get("baseUrl", ""),
                "vertexProject": sdk_cfg.get("vertexProject", ""),
                "vertexLocation": sdk_cfg.get("vertexLocation", ""),
                "approvalPolicy": approval_policy,
                "workspaces": workspaces,
                "preferChinese": prefer_chinese,
            },
            sort_keys=True,
        )

        if provider == "openai_compat":
            cfg_obj = LocalOpenAIAgentConfig(
                model=base_model,
                base_url=sdk_cfg.get("baseUrl") or "",
                system_instructions=system_instructions,
                capabilities=capabilities,
                policies=policies,
                hooks=[browser_interaction_hook],
                workspaces=workspaces,
                conversation_id=session_id,
                session_continuation_mode=ga_types.SessionContinuationMode.CREATE_OR_RESUME,
                save_dir=harness_save_dir,
                env={"OPENAI_API_KEY": sdk_cfg.get("apiKey", "")}
                if sdk_cfg.get("apiKey")
                else None,
            )
            return cfg_obj, fingerprint

        model_options = (
            GeminiModelOptions(thinking_level=thinking_level)
            if thinking_level is not None
            else None
        )

        if provider == "vertex":
            endpoint = VertexEndpoint(
                project=sdk_cfg.get("vertexProject") or None,
                location=sdk_cfg.get("vertexLocation") or None,
                api_key=sdk_cfg.get("apiKey") or None,
                base_url=sdk_cfg.get("baseUrl") or None,
                options=model_options,
            )
        else:
            endpoint = GeminiAPIEndpoint(
                api_key=sdk_cfg.get("apiKey") or None,
                base_url=sdk_cfg.get("baseUrl") or None,
                options=model_options,
            )

        target = ModelTarget(
            name=base_model,
            types=[ModelType.TEXT],
            endpoint=endpoint,
        )

        cfg_obj = LocalAgentConfig(
            models=[target],
            system_instructions=system_instructions,
            capabilities=capabilities,
            policies=policies,
            hooks=[browser_interaction_hook],
            workspaces=workspaces,
            conversation_id=session_id,
            session_continuation_mode=ga_types.SessionContinuationMode.CREATE_OR_RESUME,
            save_dir=harness_save_dir,
        )
        return cfg_obj, fingerprint

    async def get_or_start_runtime(
        self, meta: dict[str, Any], sdk_cfg: dict[str, Any]
    ) -> LiveSessionRuntime:
        session_id = meta["id"]
        cfg_obj, fingerprint = self._build_agent_config(meta, sdk_cfg)
        existing = self.sessions.get(session_id)
        if existing and existing.config_fingerprint == fingerprint and existing.agent.is_started:
            return existing

        if existing:
            await self.close_session(session_id)

        agent = Agent(cfg_obj)
        await agent.__aenter__()
        rt = LiveSessionRuntime(
            session_id=session_id,
            agent=agent,
            model_key=meta.get("model") or "gemini-4-neon-high",
            config_fingerprint=fingerprint,
        )
        self.sessions[session_id] = rt
        return rt

    async def close_session(self, session_id: str) -> None:
        # Cancel any pending approvals/questions for this session
        for req_id, p in list(self.pending_approvals.items()):
            if p.session_id == session_id and not p.future.done():
                p.future.set_result(False)
                self.pending_approvals.pop(req_id, None)
        for req_id, p in list(self.pending_questions.items()):
            if p.session_id == session_id and not p.future.done():
                p.future.set_result(ga_hooks.QuestionHookResult(responses=[], cancelled=True))
                self.pending_questions.pop(req_id, None)

        rt = self.sessions.pop(session_id, None)
        if rt:
            try:
                if rt.current_response is not None:
                    await rt.current_response.cancel()
            except Exception:
                pass
            try:
                await rt.agent.__aexit__(None, None, None)
            except Exception:
                pass

    async def close_all(self) -> None:
        for sid in list(self.sessions.keys()):
            await self.close_session(sid)

    def get_pending_for_session(self, session_id: str) -> dict[str, Any]:
        approvals = [
            {
                "requestId": p.request_id,
                "sessionId": p.session_id,
                "toolName": p.tool_name,
                "args": p.args,
                "reason": p.reason,
                "createdAt": p.created_at,
            }
            for p in self.pending_approvals.values()
            if p.session_id == session_id
        ]
        questions = [
            {
                "requestId": p.request_id,
                "sessionId": p.session_id,
                "questions": p.questions,
                "createdAt": p.created_at,
            }
            for p in self.pending_questions.values()
            if p.session_id == session_id
        ]
        return {"approvals": approvals, "questions": questions}


manager = SdkRuntimeManager()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_dirs()
    yield
    await manager.close_all()


app = FastAPI(title="Antigravity SDK Runtime", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/sdk/status")
async def sdk_status():
    cfg = load_sdk_config()
    ready, reason = is_sdk_configured(cfg)
    return {
        "available": True,
        "ready": ready,
        "error": reason,
        "provider": cfg.get("provider", "gemini"),
        "hasApiKey": bool(cfg.get("apiKey")),
        "baseUrl": cfg.get("baseUrl", ""),
        "vertexProject": cfg.get("vertexProject", ""),
        "vertexLocation": cfg.get("vertexLocation", "us-central1"),
        "approvalPolicy": cfg.get("approvalPolicy", "safe_defaults"),
        "preferChinese": bool(cfg.get("preferChinese", True)),
        "activeSessions": len(manager.sessions),
        "pendingApprovals": len(manager.pending_approvals),
        "pendingQuestions": len(manager.pending_questions),
    }


@app.post("/sdk/config")
async def update_sdk_config(req: Request):
    body = await req.json()
    save_sdk_config(body or {})
    return await sdk_status()


@app.get("/sdk/sessions")
async def list_sessions(includeArchived: bool = False):
    metas = list_all_sessions(include_archived=includeArchived)
    convs = [
        meta_to_conversation(
            m,
            is_running=bool(
                manager.sessions.get(m["id"]) and manager.sessions[m["id"]].running
            ),
        )
        for m in metas
    ]
    return {"conversations": convs}


@app.post("/sdk/sessions")
async def create_session(req: Request):
    body = await req.json()
    session_id = f"sdk_{uuid.uuid4().hex[:16]}"
    now = utc_now()
    title = (body.get("title") or "").strip()
    prompt_preview = (body.get("prompt") or "").strip()
    if not title and prompt_preview:
        title = prompt_preview[:44]

    meta = {
        "id": session_id,
        "title": title or "新独立会话",
        "model": body.get("model") or "gemini-4-neon-high",
        "uiProjectId": body.get("uiProjectId") or None,
        "workspacePath": (body.get("workspacePath") or "").strip(),
        "systemHint": (body.get("systemHint") or "").strip(),
        "approvalPolicy": body.get("approvalPolicy") or "",
        "tags": list(dict.fromkeys(body.get("tags") or [])),
        "pinned": False,
        "starred": False,
        "archived": False,
        "createdAt": now,
        "updatedAt": now,
        "messages": [],
    }
    save_session_meta(meta)
    return {"conversation": meta_to_conversation(meta, is_running=False)}


@app.get("/sdk/sessions/{session_id}")
async def get_session(session_id: str):
    meta = load_session_meta(session_id)
    if not meta:
        raise HTTPException(status_code=404, detail="SDK 会话不存在")
    rt = manager.sessions.get(session_id)
    is_running = bool(rt and rt.running)
    messages = meta.get("messages") or []
    timeline = []
    for m_idx, msg in enumerate(messages):
        for tc in msg.get("toolCalls") or []:
            timeline.append(
                {
                    "stepIndex": m_idx,
                    "type": "tool_call",
                    "name": tc.get("name", "tool"),
                    "timestamp": tc.get("timestamp") or msg.get("timestamp"),
                }
            )
    return {
        "conversation": meta_to_conversation(meta, is_running=is_running),
        "transcript": {
            "messages": messages,
            "timeline": timeline,
            "totalSteps": len(messages),
            "source": "sdk_runtime",
        },
        "artifacts": [],
        "pending": manager.get_pending_for_session(session_id),
    }


@app.patch("/sdk/sessions/{session_id}")
async def patch_session(session_id: str, req: Request):
    meta = load_session_meta(session_id)
    if not meta:
        raise HTTPException(status_code=404, detail="SDK 会话不存在")
    body = await req.json()
    for field_name in (
        "title",
        "pinned",
        "starred",
        "archived",
        "tags",
        "uiProjectId",
        "model",
        "workspacePath",
        "approvalPolicy",
        "systemHint",
    ):
        if field_name in body:
            meta[field_name] = body[field_name]
    meta["updatedAt"] = utc_now()
    save_session_meta(meta)
    rt = manager.sessions.get(session_id)
    return {"conversation": meta_to_conversation(meta, is_running=bool(rt and rt.running))}


@app.delete("/sdk/sessions/{session_id}")
async def delete_session(session_id: str):
    await manager.close_session(session_id)
    sdir = session_dir(session_id)
    if sdir.exists():
        shutil.rmtree(sdir, ignore_errors=True)
    return {"deleted": True}


@app.post("/sdk/sessions/{session_id}/cancel")
async def cancel_session_turn(session_id: str):
    rt = manager.sessions.get(session_id)
    if rt and rt.current_response is not None:
        try:
            await rt.current_response.cancel()
        except Exception:
            pass
    # Also unblock any pending approvals/questions
    for req_id, p in list(manager.pending_approvals.items()):
        if p.session_id == session_id and not p.future.done():
            p.future.set_result(False)
    for req_id, p in list(manager.pending_questions.items()):
        if p.session_id == session_id and not p.future.done():
            p.future.set_result(ga_hooks.QuestionHookResult(responses=[], cancelled=True))
    return {"cancelled": True}


@app.post("/sdk/approvals/{request_id}")
async def resolve_approval(request_id: str, req: Request):
    pending = manager.pending_approvals.get(request_id)
    if not pending:
        raise HTTPException(status_code=404, detail="审批请求不存在或已过期")
    body = await req.json()
    allow = bool(body.get("allow", False))
    if not pending.future.done():
        pending.future.set_result(allow)
    return {"ok": True, "requestId": request_id, "allow": allow}


@app.post("/sdk/questions/{request_id}")
async def resolve_question(request_id: str, req: Request):
    pending = manager.pending_questions.get(request_id)
    if not pending:
        raise HTTPException(status_code=404, detail="提问请求不存在或已过期")
    body = await req.json()
    cancelled = bool(body.get("cancelled", False))
    raw_responses = body.get("responses") or []
    typed_responses = [
        ga_types.QuestionResponse(
            selected_option_ids=r.get("selectedOptionIds") or None,
            freeform_response=r.get("freeformResponse") or "",
            skipped=bool(r.get("skipped", False)),
        )
        for r in raw_responses
    ]
    result = ga_hooks.QuestionHookResult(responses=typed_responses, cancelled=cancelled)
    if not pending.future.done():
        pending.future.set_result(result)
    return {"ok": True, "requestId": request_id, "cancelled": cancelled}


def sse_format(event_name: str, payload: dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


@app.post("/sdk/sessions/{session_id}/messages")
async def send_session_message(session_id: str, req: Request):
    meta = load_session_meta(session_id)
    if not meta:
        raise HTTPException(status_code=404, detail="SDK 会话不存在")

    body = await req.json()
    prompt = (body.get("prompt") or "").strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="消息内容不能为空")

    if body.get("model"):
        meta["model"] = body["model"]
    if body.get("approvalPolicy"):
        meta["approvalPolicy"] = body["approvalPolicy"]
    if body.get("workspacePath") is not None and body.get("workspacePath") != "":
        meta["workspacePath"] = body["workspacePath"]

    sdk_cfg = load_sdk_config()
    ready, err_msg = is_sdk_configured(sdk_cfg)
    if not ready:
        raise HTTPException(status_code=400, detail=err_msg)

    # Update auto title if still default
    if not meta.get("messages") and (not meta.get("title") or meta["title"] == "新独立会话"):
        meta["title"] = prompt[:44]

    user_msg = {
        "id": f"msg_{uuid.uuid4().hex[:10]}",
        "role": "user",
        "content": prompt,
        "timestamp": utc_now(),
    }
    meta.setdefault("messages", []).append(user_msg)
    meta["updatedAt"] = utc_now()
    save_session_meta(meta)

    async def event_stream() -> AsyncIterator[str]:
        yield sse_format("user_message", {"message": user_msg})
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

        try:
            rt = await manager.get_or_start_runtime(meta, sdk_cfg)
        except Exception as exc:
            yield sse_format("error", {"message": f"启动 Antigravity SDK 失败: {exc}"})
            return

        if rt.lock.locked():
            yield sse_format("error", {"message": "当前会话上一轮仍在执行中，请稍候或先取消"})
            return

        async with rt.lock:
            rt.event_queue = queue
            rt.running = True

            assistant_msg: dict[str, Any] = {
                "id": f"msg_{uuid.uuid4().hex[:10]}",
                "role": "assistant",
                "content": "",
                "thinking": "",
                "toolCalls": [],
                "model": meta.get("model", "gemini-4-neon-high"),
                "timestamp": utc_now(),
                "tokens": {"input": 0, "output": 0, "cacheRead": 0},
            }
            tool_call_index: dict[str, dict[str, Any]] = {}

            async def run_turn() -> None:
                try:
                    response = await rt.agent.chat(prompt)
                    rt.current_response = response
                    async for chunk in response.chunks:
                        if isinstance(chunk, ga_types.Thought):
                            if chunk.text:
                                assistant_msg["thinking"] += chunk.text
                                await queue.put(
                                    {"event": "thought_delta", "data": {"text": chunk.text}}
                                )
                        elif isinstance(chunk, ga_types.Text):
                            if chunk.text:
                                assistant_msg["content"] += chunk.text
                                await queue.put(
                                    {"event": "text_delta", "data": {"text": chunk.text}}
                                )
                        elif isinstance(chunk, ga_types.ToolCall):
                            tc_id = chunk.id or f"tc_{uuid.uuid4().hex[:8]}"
                            tc_name = (
                                chunk.name.value
                                if hasattr(chunk.name, "value")
                                else str(chunk.name)
                            )
                            tc_obj = {
                                "id": tc_id,
                                "name": tc_name,
                                "args": serialize_safe(chunk.args or {}),
                                "output": "",
                                "status": "running",
                                "timestamp": utc_now(),
                            }
                            assistant_msg["toolCalls"].append(tc_obj)
                            tool_call_index[tc_id] = tc_obj
                            await queue.put({"event": "tool_call", "data": tc_obj})
                        elif isinstance(chunk, ga_types.ToolResult):
                            tc_id = chunk.id or ""
                            tc_name = (
                                chunk.name.value
                                if hasattr(chunk.name, "value")
                                else str(chunk.name)
                            )
                            res_text = ""
                            if chunk.error:
                                res_text = f"Error: {chunk.error}"
                            elif chunk.result is not None:
                                serialized = serialize_safe(chunk.result)
                                res_text = (
                                    serialized
                                    if isinstance(serialized, str)
                                    else json.dumps(serialized, ensure_ascii=False, indent=2)
                                )
                            target_tc = tool_call_index.get(tc_id)
                            if not target_tc:
                                for existing_tc in reversed(assistant_msg["toolCalls"]):
                                    if existing_tc["name"] == tc_name and existing_tc["status"] == "running":
                                        target_tc = existing_tc
                                        break
                            if target_tc:
                                target_tc["output"] = res_text
                                target_tc["status"] = "error" if chunk.error else "done"
                            await queue.put(
                                {
                                    "event": "tool_result",
                                    "data": {
                                        "id": target_tc["id"] if target_tc else tc_id,
                                        "name": tc_name,
                                        "output": res_text,
                                        "status": "error" if chunk.error else "done",
                                    },
                                }
                            )

                    usage = getattr(response, "usage_metadata", None)
                    if usage is not None:
                        assistant_msg["tokens"] = {
                            "input": int(getattr(usage, "input_tokens", 0) or 0),
                            "output": int(getattr(usage, "output_tokens", 0) or 0),
                            "cacheRead": int(getattr(usage, "cached_input_tokens", 0) or 0),
                        }

                    latest_meta = load_session_meta(session_id) or meta
                    latest_meta.setdefault("messages", []).append(assistant_msg)
                    latest_meta["updatedAt"] = utc_now()
                    save_session_meta(latest_meta)

                    await queue.put(
                        {
                            "event": "turn_done",
                            "data": {
                                "message": assistant_msg,
                                "conversation": meta_to_conversation(latest_meta, is_running=False),
                            },
                        }
                    )
                except asyncio.CancelledError:
                    await queue.put({"event": "error", "data": {"message": "本轮生成已取消"}})
                except Exception as exc:
                    # Save partial output if any
                    if assistant_msg["content"] or assistant_msg["thinking"] or assistant_msg["toolCalls"]:
                        latest_meta = load_session_meta(session_id) or meta
                        latest_meta.setdefault("messages", []).append(assistant_msg)
                        latest_meta["updatedAt"] = utc_now()
                        save_session_meta(latest_meta)
                    await queue.put({"event": "error", "data": {"message": str(exc)}})
                finally:
                    rt.current_response = None
                    rt.running = False
                    await queue.put({"event": "__END__", "data": {}})

            task = asyncio.create_task(run_turn())
            try:
                while True:
                    try:
                        item = await asyncio.wait_for(queue.get(), timeout=15.0)
                    except asyncio.TimeoutError:
                        yield ": keepalive\n\n"
                        continue
                    if item["event"] == "__END__":
                        break
                    yield sse_format(item["event"], item["data"])
            finally:
                if not task.done():
                    task.cancel()
                rt.event_queue = None

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


if __name__ == "__main__":
    print(f"\n🧠 Antigravity Python SDK Runtime starting on http://127.0.0.1:{SDK_PORT}")
    uvicorn.run(app, host="127.0.0.1", port=SDK_PORT, log_level="warning")
