from api.handler import handler, route_request


def test_handler_is_importable():
    assert callable(handler)


def test_route_request_returns_404_for_unmatched_route(db_conn):
    result = route_request(
        db_conn,
        lambda message: None,
        lambda tenant_id, conversation_id, text, message_id: None,
        {"path": "/services", "requestContext": {}},
    )
    assert result["statusCode"] == 404
