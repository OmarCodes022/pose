from notifier.handler import handler


def test_handler_is_importable():
    assert callable(handler)
