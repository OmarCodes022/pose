import json

from notifier.handler import handler


def test_handles_empty_batch():
    assert handler({"Records": []}, None) == {"statusCode": 200}


def test_handles_one_record():
    event = {"Records": [{"body": json.dumps({"event": "booking_expired", "tenant_id": "t1"})}]}
    assert handler(event, None) == {"statusCode": 200}
