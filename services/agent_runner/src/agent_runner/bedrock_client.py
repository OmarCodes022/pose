"""Raw Bedrock `converse` tool loop (SPEC.md section 7.1).

No agent framework: this is the owned tool-use loop the spec calls
for instead of Strands or a Claude SDK wrapper. Throttling/quota
exhaustion is never retried silently - it's raised as
BedrockUnavailable so the caller can either fail loud (paging ops) or
fall back to the direct Anthropic API, and either way the event is
distinguishable in logs for an ops alert.
"""
from __future__ import annotations

import json
import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger(__name__)

MAX_TOOL_ITERATIONS = 8

_THROTTLE_ERROR_CODES = {"ThrottlingException", "ServiceQuotaExceededException", "ModelNotReadyException"}


class BedrockUnavailable(Exception):
    """Bedrock throttling or quota exhaustion. Never retried silently."""


@dataclass
class ToolResult:
    content: dict[str, Any]
    is_error: bool = False


@dataclass
class ConverseResult:
    text: str
    used_fallback: bool = False
    iterations: int = 0


ToolExecutor = Callable[[str, dict[str, Any]], ToolResult]


class ConverseClient:
    """Wraps Bedrock's converse API (plus an optional Anthropic fallback)
    behind one call_with_tools() that runs the full tool-use loop."""

    def __init__(
        self,
        model_id: str,
        tool_specs: list[dict[str, Any]],
        *,
        bedrock_client: Any = None,
        anthropic_fallback: "AnthropicFallback | None" = None,
    ) -> None:
        self._model_id = model_id
        self._tool_specs = tool_specs
        self._bedrock = bedrock_client or boto3.client("bedrock-runtime")
        self._anthropic_fallback = anthropic_fallback

    def call_with_tools(
        self,
        system_blocks: list[dict[str, Any]],
        messages: list[dict[str, Any]],
        tool_executor: ToolExecutor,
    ) -> ConverseResult:
        used_fallback = False
        for iteration in range(1, MAX_TOOL_ITERATIONS + 1):
            try:
                response = self._invoke(system_blocks, messages)
            except BedrockUnavailable:
                if self._anthropic_fallback is None:
                    raise
                logger.warning("bedrock_fallback_activated model=%s", self._model_id)
                used_fallback = True
                response = self._anthropic_fallback.invoke(system_blocks, messages, self._tool_specs)

            message = response["output"]["message"]
            messages.append(message)
            stop_reason = response["stopReason"]

            if stop_reason != "tool_use":
                return ConverseResult(
                    text=_extract_text(message), used_fallback=used_fallback, iterations=iteration
                )

            tool_result_blocks = []
            for block in message["content"]:
                tool_use = block.get("toolUse")
                if tool_use is None:
                    continue
                result = tool_executor(tool_use["name"], tool_use.get("input", {}))
                tool_result_blocks.append(
                    {
                        "toolResult": {
                            "toolUseId": tool_use["toolUseId"],
                            "content": [{"json": result.content}],
                            "status": "error" if result.is_error else "success",
                        }
                    }
                )
            messages.append({"role": "user", "content": tool_result_blocks})

        raise RuntimeError(f"tool loop exceeded {MAX_TOOL_ITERATIONS} iterations")

    def _invoke(self, system_blocks: list[dict[str, Any]], messages: list[dict[str, Any]]) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "modelId": self._model_id,
            "system": system_blocks,
            "messages": messages,
        }
        if self._tool_specs:
            kwargs["toolConfig"] = {"tools": self._tool_specs}
        try:
            return self._bedrock.converse(**kwargs)
        except ClientError as exc:
            error_code = exc.response.get("Error", {}).get("Code", "")
            if error_code in _THROTTLE_ERROR_CODES:
                raise BedrockUnavailable(str(exc)) from exc
            raise


class AnthropicFallback:
    """Direct Anthropic API fallback for Bedrock quota exhaustion (section
    7.1). Translates between Bedrock's converse shapes and the Anthropic
    SDK so ConverseClient's tool loop doesn't need to know which backend
    answered."""

    def __init__(self, api_key: str, model_id: str, max_tokens: int = 1024) -> None:
        import anthropic

        self._client = anthropic.Anthropic(api_key=api_key)
        self._model_id = model_id
        self._max_tokens = max_tokens

    def invoke(
        self, system_blocks: list[dict[str, Any]], messages: list[dict[str, Any]], tool_specs: list[dict[str, Any]]
    ) -> dict[str, Any]:
        system_text = "\n\n".join(block["text"] for block in system_blocks if "text" in block)
        response = self._client.messages.create(
            model=self._model_id,
            system=system_text,
            messages=[_to_anthropic_message(m) for m in messages],
            tools=[_to_anthropic_tool(t) for t in tool_specs],
            max_tokens=self._max_tokens,
        )
        return _from_anthropic_response(response)


def _extract_text(message: dict[str, Any]) -> str:
    return "".join(block["text"] for block in message.get("content", []) if "text" in block)


def _to_anthropic_message(message: dict[str, Any]) -> dict[str, Any]:
    content = []
    for block in message["content"]:
        if "text" in block:
            content.append({"type": "text", "text": block["text"]})
        elif "toolUse" in block:
            tool_use = block["toolUse"]
            content.append(
                {
                    "type": "tool_use",
                    "id": tool_use["toolUseId"],
                    "name": tool_use["name"],
                    "input": tool_use.get("input", {}),
                }
            )
        elif "toolResult" in block:
            tool_result = block["toolResult"]
            result_content = tool_result["content"][0]
            result_text = json.dumps(result_content.get("json", result_content.get("text", "")))
            content.append(
                {
                    "type": "tool_result",
                    "tool_use_id": tool_result["toolUseId"],
                    "content": result_text,
                    "is_error": tool_result.get("status") == "error",
                }
            )
    return {"role": message["role"], "content": content}


def _to_anthropic_tool(tool_spec: dict[str, Any]) -> dict[str, Any]:
    spec = tool_spec["toolSpec"]
    return {
        "name": spec["name"],
        "description": spec.get("description", ""),
        "input_schema": spec["inputSchema"]["json"],
    }


def _from_anthropic_response(response: Any) -> dict[str, Any]:
    content_blocks: list[dict[str, Any]] = []
    for block in response.content:
        if block.type == "text":
            content_blocks.append({"text": block.text})
        elif block.type == "tool_use":
            content_blocks.append(
                {"toolUse": {"toolUseId": block.id, "name": block.name, "input": block.input}}
            )
    stop_reason = "tool_use" if response.stop_reason == "tool_use" else "end_turn"
    return {
        "output": {"message": {"role": "assistant", "content": content_blocks}},
        "stopReason": stop_reason,
    }
