from booking_sweeper.handler import _publish_notif_events, handler


def test_publish_notif_events_is_a_noop_for_an_empty_batch():
    # Must not even try to construct an SQS client (no AWS creds in this test).
    _publish_notif_events([])


def test_handler_is_importable():
    assert callable(handler)
