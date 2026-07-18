import pytest
from botocore.exceptions import ClientError

from agent_runner.bedrock_client import (
    BedrockUnavailable,
    ConverseClient,
    ToolResult,
    _from_anthropic_response,
    _to_anthropic_message,
    _to_anthropic_tool,
)


class FakeBedrockClient:
    def __init__(self, responses):
        self._responses = list(responses)
        self.calls = []

    def converse(self, **kwargs):
        self.calls.append(kwargs)
        response = self._responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


class FakeAnthropicFallback:
    def __init__(self, response):
        self._response = response
        self.calls = 0

    def invoke(self, system_blocks, messages, tool_specs):
        self.calls += 1
        return self._response


def _throttle_error():
    return ClientError({"Error": {"Code": "ThrottlingException", "Message": "slow down"}}, "Converse")


def _text_response(text):
    return {
        "output": {"message": {"role": "assistant", "content": [{"text": text}]}},
        "stopReason": "end_turn",
    }


def _tool_use_response(tool_use_id, name, input_):
    return {
        "output": {
            "message": {
                "role": "assistant",
                "content": [{"toolUse": {"toolUseId": tool_use_id, "name": name, "input": input_}}],
            }
        },
        "stopReason": "tool_use",
    }


def test_returns_text_on_first_response_without_tool_use():
    client = ConverseClient("model-1", tool_specs=[], bedrock_client=FakeBedrockClient([_text_response("bonjour")]))
    result = client.call_with_tools(
        [{"text": "system"}],
        [{"role": "user", "content": [{"text": "salut"}]}],
        tool_executor=lambda name, args: ToolResult({}),
    )
    assert result.text == "bonjour"
    assert result.used_fallback is False
    assert result.iterations == 1


def test_runs_tool_then_returns_final_text():
    responses = [
        _tool_use_response("t1", "get_services", {}),
        _text_response("voici nos services"),
    ]
    fake = FakeBedrockClient(responses)
    client = ConverseClient("model-1", tool_specs=[{"toolSpec": {"name": "get_services"}}], bedrock_client=fake)

    calls = []

    def executor(name, args):
        calls.append((name, args))
        return ToolResult(content={"services": []})

    messages = [{"role": "user", "content": [{"text": "quels sont vos services"}]}]
    result = client.call_with_tools([{"text": "system"}], messages, tool_executor=executor)

    assert result.text == "voici nos services"
    assert result.iterations == 2
    assert calls == [("get_services", {})]
    assert messages[-2]["role"] == "user"
    assert messages[-2]["content"][0]["toolResult"]["toolUseId"] == "t1"
    assert messages[-1]["role"] == "assistant"


def test_exceeding_max_iterations_raises():
    responses = [_tool_use_response(f"t{i}", "loop", {}) for i in range(20)]
    fake = FakeBedrockClient(responses)
    client = ConverseClient("model-1", tool_specs=[{"toolSpec": {"name": "loop"}}], bedrock_client=fake)
    with pytest.raises(RuntimeError):
        client.call_with_tools(
            [{"text": "system"}],
            [{"role": "user", "content": [{"text": "hi"}]}],
            tool_executor=lambda n, a: ToolResult({}),
        )


def test_throttling_without_fallback_raises_bedrock_unavailable():
    fake = FakeBedrockClient([_throttle_error()])
    client = ConverseClient("model-1", tool_specs=[], bedrock_client=fake)
    with pytest.raises(BedrockUnavailable):
        client.call_with_tools(
            [{"text": "system"}],
            [{"role": "user", "content": [{"text": "hi"}]}],
            tool_executor=lambda n, a: ToolResult({}),
        )


def test_throttling_with_fallback_uses_it_and_marks_result():
    fake_bedrock = FakeBedrockClient([_throttle_error()])
    fallback = FakeAnthropicFallback(_text_response("reponse de secours"))
    client = ConverseClient("model-1", tool_specs=[], bedrock_client=fake_bedrock, anthropic_fallback=fallback)
    result = client.call_with_tools(
        [{"text": "system"}],
        [{"role": "user", "content": [{"text": "hi"}]}],
        tool_executor=lambda n, a: ToolResult({}),
    )
    assert result.text == "reponse de secours"
    assert result.used_fallback is True
    assert fallback.calls == 1


def test_non_throttling_client_error_propagates_unchanged():
    error = ClientError({"Error": {"Code": "ValidationException", "Message": "bad input"}}, "Converse")
    fake = FakeBedrockClient([error])
    client = ConverseClient("model-1", tool_specs=[], bedrock_client=fake)
    with pytest.raises(ClientError):
        client.call_with_tools(
            [{"text": "system"}],
            [{"role": "user", "content": [{"text": "hi"}]}],
            tool_executor=lambda n, a: ToolResult({}),
        )


def test_to_anthropic_message_translates_text_and_tool_use():
    bedrock_message = {
        "role": "assistant",
        "content": [
            {"text": "hello"},
            {"toolUse": {"toolUseId": "t1", "name": "get_services", "input": {"x": 1}}},
        ],
    }
    result = _to_anthropic_message(bedrock_message)
    assert result["role"] == "assistant"
    assert result["content"][0] == {"type": "text", "text": "hello"}
    assert result["content"][1]["type"] == "tool_use"
    assert result["content"][1]["id"] == "t1"


def test_to_anthropic_message_translates_tool_result():
    tool_result_message = {
        "role": "user",
        "content": [
            {"toolResult": {"toolUseId": "t1", "content": [{"json": {"ok": True}}], "status": "success"}}
        ],
    }
    translated = _to_anthropic_message(tool_result_message)
    assert translated["content"][0]["type"] == "tool_result"
    assert translated["content"][0]["tool_use_id"] == "t1"
    assert translated["content"][0]["is_error"] is False


def test_to_anthropic_tool_translates_tool_spec():
    tool_spec = {
        "toolSpec": {
            "name": "get_services",
            "description": "list services",
            "inputSchema": {"json": {"type": "object"}},
        }
    }
    result = _to_anthropic_tool(tool_spec)
    assert result == {"name": "get_services", "description": "list services", "input_schema": {"type": "object"}}


class _FakeAnthropicBlock:
    def __init__(self, type_, **kwargs):
        self.type = type_
        for key, value in kwargs.items():
            setattr(self, key, value)


class _FakeAnthropicResponse:
    def __init__(self, content, stop_reason):
        self.content = content
        self.stop_reason = stop_reason


def test_from_anthropic_response_translates_text_and_tool_use():
    response = _FakeAnthropicResponse(
        content=[
            _FakeAnthropicBlock("text", text="bonjour"),
            _FakeAnthropicBlock("tool_use", id="t1", name="get_services", input={}),
        ],
        stop_reason="tool_use",
    )
    result = _from_anthropic_response(response)
    assert result["stopReason"] == "tool_use"
    message = result["output"]["message"]
    assert message["content"][0] == {"text": "bonjour"}
    assert message["content"][1]["toolUse"]["toolUseId"] == "t1"
