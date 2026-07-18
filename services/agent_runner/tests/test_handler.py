import json

from agent_runner.handler import handler


def test_handles_empty_batch():
    assert handler({"Records": []}, None) == {"statusCode": 200}


def test_handles_one_record():
    event = {"Records": [{"body": json.dumps({"conversation_id": "abc-123"})}]}
    assert handler(event, None) == {"statusCode": 200}
