from api.handler import handler, route_request


def test_handler_is_importable():
    assert callable(handler)


def test_route_request_returns_404_for_unmatched_route(db_conn):
    result = route_request(
        db_conn,
        lambda message: None,
        lambda envelope: None,
        lambda tenant_id, event, payload: None,
        {"path": "/services", "requestContext": {}},
    )
    assert result["statusCode"] == 404


def test_route_request_returns_404_for_wa_session_link_without_a_launcher(db_conn):
    result = route_request(
        db_conn,
        lambda message: None,
        lambda envelope: None,
        lambda tenant_id, event, payload: None,
        {"path": "/wa-session/link", "httpMethod": "POST", "requestContext": {}},
    )
    assert result["statusCode"] == 404


def test_route_request_dispatches_patch_conversation_flags():
    # Auth rejects before any query runs, so conn=None proves the dispatch
    # without a database: a routed PATCH /conversations/{id} is a 401 here,
    # an unrouted one would be the 404 fallback.
    result = route_request(
        None,
        lambda message: None,
        lambda envelope: None,
        lambda tenant_id, event, payload: None,
        {"path": "/conversations/abc123", "httpMethod": "PATCH", "requestContext": {}},
    )
    assert result["statusCode"] == 401


def test_route_request_returns_404_for_wa_session_delete_without_a_stopper():
    # Same guard as the link route: with no stop_worker injected the
    # DELETE cannot disconnect, so it falls through to the not-found shape.
    result = route_request(
        None,
        lambda message: None,
        lambda envelope: None,
        lambda tenant_id, event, payload: None,
        {"path": "/wa-session", "httpMethod": "DELETE", "requestContext": {}},
    )
    assert result["statusCode"] == 404


def test_route_request_dispatches_delete_wa_session():
    # A stopper is provided so routing reaches the handler; auth rejects
    # before any query runs, so conn=None proves the dispatch: a routed
    # DELETE /wa-session is a 401 here, an unrouted one would be 404.
    result = route_request(
        None,
        lambda message: None,
        lambda envelope: None,
        lambda tenant_id, event, payload: None,
        {"path": "/wa-session", "httpMethod": "DELETE", "requestContext": {}},
        stop_worker=lambda tenant_id, task_arn: None,
    )
    assert result["statusCode"] == 401
