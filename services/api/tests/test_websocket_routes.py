import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.websocket_routes import cognito_sub_from_access_token, handle_ws_connect, handle_ws_disconnect, route_websocket_event


def _seed_tenant(conn, tenant_id, cognito_sub):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub),
        )


class FakeCognitoClient:
    def __init__(self, tokens_to_subs=None, raises=False):
        self.tokens_to_subs = tokens_to_subs or {}
        self.raises = raises

    def get_user(self, AccessToken):  # noqa: N803 - matches boto3's real kwarg casing
        if self.raises or AccessToken not in self.tokens_to_subs:
            raise Exception("NotAuthorizedException")
        return {"UserAttributes": [{"Name": "sub", "Value": self.tokens_to_subs[AccessToken]}, {"Name": "email", "Value": "x@example.com"}]}


def _connect_event(token=None, connection_id="conn-1"):
    event = {"requestContext": {"routeKey": "$connect", "connectionId": connection_id}}
    if token is not None:
        event["queryStringParameters"] = {"token": token}
    return event


def test_cognito_sub_from_access_token_returns_sub_on_success():
    client = FakeCognitoClient(tokens_to_subs={"tok1": "sub-1"})
    assert cognito_sub_from_access_token(client, "tok1") == "sub-1"


def test_cognito_sub_from_access_token_returns_none_on_failure():
    client = FakeCognitoClient(raises=True)
    assert cognito_sub_from_access_token(client, "bad-token") is None


def test_handle_ws_connect_records_the_connection(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = f"sub-{uuid.uuid4()}"
    _seed_tenant(db_conn, tenant_id, cognito_sub)
    client = FakeCognitoClient(tokens_to_subs={"tok1": cognito_sub})

    result = handle_ws_connect(db_conn, client, _connect_event(token="tok1", connection_id="conn-1"))

    assert result["statusCode"] == 200
    row = db_conn.execute("SELECT tenant_id FROM ws_connections WHERE connection_id = %s", ("conn-1",)).fetchone()
    assert row == (tenant_id,)


def test_handle_ws_connect_401_when_no_token(db_conn):
    result = handle_ws_connect(db_conn, FakeCognitoClient(), _connect_event(token=None))
    assert result["statusCode"] == 401


def test_handle_ws_connect_401_when_token_is_invalid(db_conn):
    result = handle_ws_connect(db_conn, FakeCognitoClient(raises=True), _connect_event(token="bad"))
    assert result["statusCode"] == 401


def test_handle_ws_connect_403_when_not_linked_to_a_tenant(db_conn):
    client = FakeCognitoClient(tokens_to_subs={"tok1": "sub-with-no-tenant"})
    result = handle_ws_connect(db_conn, client, _connect_event(token="tok1"))
    assert result["statusCode"] == 403


def test_handle_ws_disconnect_removes_the_connection(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = f"sub-{uuid.uuid4()}"
    _seed_tenant(db_conn, tenant_id, cognito_sub)
    db_conn.execute("INSERT INTO ws_connections (connection_id, tenant_id) VALUES (%s, %s)", ("conn-1", tenant_id))

    result = handle_ws_disconnect(db_conn, {"requestContext": {"routeKey": "$disconnect", "connectionId": "conn-1"}})

    assert result["statusCode"] == 200
    assert db_conn.execute("SELECT 1 FROM ws_connections WHERE connection_id = %s", ("conn-1",)).fetchone() is None


def test_route_websocket_event_dispatches_connect(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = f"sub-{uuid.uuid4()}"
    _seed_tenant(db_conn, tenant_id, cognito_sub)
    client = FakeCognitoClient(tokens_to_subs={"tok1": cognito_sub})

    result = route_websocket_event(db_conn, client, _connect_event(token="tok1"))

    assert result["statusCode"] == 200
    assert db_conn.execute("SELECT 1 FROM ws_connections WHERE connection_id = %s", ("conn-1",)).fetchone() is not None


def test_route_websocket_event_dispatches_disconnect(db_conn):
    tenant_id = uuid.uuid4()
    db_conn.execute("INSERT INTO tenants (id, business_name, languages, default_language, timezone) VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')", (tenant_id, Jsonb(["fr"])))
    db_conn.execute("INSERT INTO ws_connections (connection_id, tenant_id) VALUES (%s, %s)", ("conn-1", tenant_id))

    result = route_websocket_event(db_conn, FakeCognitoClient(), {"requestContext": {"routeKey": "$disconnect", "connectionId": "conn-1"}})

    assert result["statusCode"] == 200
    assert db_conn.execute("SELECT 1 FROM ws_connections WHERE connection_id = %s", ("conn-1",)).fetchone() is None


def test_route_websocket_event_default_route_is_a_noop_ack(db_conn):
    result = route_websocket_event(db_conn, FakeCognitoClient(), {"requestContext": {"routeKey": "$default", "connectionId": "conn-1"}})
    assert result["statusCode"] == 200
