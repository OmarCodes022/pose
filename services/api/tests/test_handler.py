from api.handler import handler


def test_returns_ok_for_unknown_route():
    assert handler({}, None) == {"statusCode": 200, "body": "{}"}
