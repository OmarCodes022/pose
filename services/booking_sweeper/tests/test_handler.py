from booking_sweeper.handler import handler


def test_tick_returns_ok():
    assert handler({}, None) == {"statusCode": 200, "transitioned": 0}
