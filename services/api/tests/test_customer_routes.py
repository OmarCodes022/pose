import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.auth import RequestError
from api.customer_routes import (
    fetch_customer_detail,
    handle_get_customer_request,
    handle_search_customers_request,
    handle_update_customer_request,
    normalize_tags,
    search_customers,
)


def _seed_tenant(conn, tenant_id, default_language="fr"):
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, %s, 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), default_language, cognito_sub),
        )
    return cognito_sub


def _seed_customer(conn, tenant_id, customer_id, display_name, **overrides):
    phone_number = f"+336{str(uuid.uuid4().int)[:8]}"
    fields = {"tags": Jsonb([]), "notes": None, "vip_note": None, "blocked": False, **overrides}
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name, tags, notes, vip_note, blocked) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (customer_id, tenant_id, phone_number, display_name, fields["tags"], fields["notes"], fields["vip_note"], fields["blocked"]),
        )


def _seed_service(conn, tenant_id, service_id, name="Massage"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min) VALUES (%s, %s, %s, 60)",
            (service_id, tenant_id, Jsonb({"fr": {"name": name}})),
        )


def _seed_booking(conn, tenant_id, customer_id, service_id, starts_at, state="confirmed"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, starts_at, ends_at, state, created_by) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, 'agent')",
            (tenant_id, customer_id, service_id, starts_at, starts_at + timedelta(hours=1), state),
        )


def _event(cognito_sub, path, method="GET", body=None, query=None):
    event = {"path": path, "httpMethod": method, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    if query is not None:
        event["queryStringParameters"] = query
    return event


def _set_wa_identity(conn, tenant_id, customer_id, *, wa_name=None, contact_name=None, photo_url=None):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "UPDATE customers SET wa_name = %s, contact_name = %s, photo_url = %s "
            "WHERE tenant_id = %s AND id = %s",
            (wa_name, contact_name, photo_url, tenant_id, customer_id),
        )


def test_fetch_customer_detail_resolves_name_by_precedence_and_exposes_photo(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    # No override yet: seed the WhatsApp-captured signals only.
    _seed_customer(db_conn, tenant_id, customer_id, None)
    _set_wa_identity(
        db_conn, tenant_id, customer_id,
        wa_name="Jamal (push)", contact_name="Maman", photo_url="https://pps/jamal.jpg",
    )

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(customer_id))
    # Saved contact name beats the push name when there is no manual override.
    assert detail["resolved_name"] == "Maman"
    assert detail["wa_name"] == "Jamal (push)"
    assert detail["contact_name"] == "Maman"
    assert detail["photo_url"] == "https://pps/jamal.jpg"
    assert detail["display_name"] is None

    # The owner's manual override wins over everything once set.
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "UPDATE customers SET display_name = %s WHERE tenant_id = %s AND id = %s",
            ("Jamal B.", tenant_id, customer_id),
        )
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(customer_id))
    assert detail["resolved_name"] == "Jamal B."


def test_fetch_customer_detail_resolved_name_falls_back_to_push_name_then_number(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    # Only a push name, no saved contact name / override -> push name shows.
    with_push = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, with_push, None)
    _set_wa_identity(db_conn, tenant_id, with_push, wa_name="Sofia")
    # Nothing at all -> the phone number is the final fallback.
    bare = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, bare, None)

    with tenant_scope(db_conn, tenant_id):
        push_detail = fetch_customer_detail(db_conn, str(tenant_id), str(with_push))
        bare_detail = fetch_customer_detail(db_conn, str(tenant_id), str(bare))
    assert push_detail["resolved_name"] == "Sofia"
    assert bare_detail["resolved_name"] == bare_detail["phone_number"]
    assert bare_detail["photo_url"] is None


def test_fetch_customer_detail_returns_fields_and_booking_history_newest_first(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal", tags=Jsonb(["vip"]), notes="prefers evenings")
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id, "Massage suedois")
    now = datetime.now(timezone.utc)
    _seed_booking(db_conn, tenant_id, customer_id, service_id, now - timedelta(days=7), state="completed")
    _seed_booking(db_conn, tenant_id, customer_id, service_id, now + timedelta(days=1), state="confirmed")

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(customer_id))

    assert detail["display_name"] == "Jamal"
    assert detail["tags"] == ["vip"]
    assert detail["notes"] == "prefers evenings"
    assert detail["blocked"] is False
    assert len(detail["bookings"]) == 2
    assert detail["bookings"][0]["state"] == "confirmed"
    assert detail["bookings"][0]["service_name"] == "Massage suedois"
    assert detail["bookings"][1]["state"] == "completed"


def test_fetch_customer_detail_exposes_created_at_and_active_language(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id, default_language="fr")
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, last_message_at) "
            "VALUES (gen_random_uuid(), %s, %s, 'en', now())",
            (tenant_id, customer_id),
        )

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(customer_id))

    assert detail["created_at"] is not None
    # most-recent conversation drives the locale prefix, not the tenant default
    assert detail["active_language"] == "en"
    # its id rides along for the contact sheet's Open chat
    assert detail["conversation_id"] is not None


def test_fetch_customer_detail_active_language_falls_back_to_tenant_default(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id, default_language="es")
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "No conv yet")

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(customer_id))

    assert detail["active_language"] == "es"


def test_fetch_customer_detail_includes_service_price_on_booking_history(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")
    service_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, price_min, price_max) "
            "VALUES (%s, %s, %s, 60, 70, 70)",
            (service_id, tenant_id, Jsonb({"fr": {"name": "Massage"}})),
        )
    _seed_booking(db_conn, tenant_id, customer_id, service_id, datetime.now(timezone.utc), state="completed")

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(customer_id))

    assert detail["bookings"][0]["price_min"] == 70.0
    assert detail["bookings"][0]["price_max"] == 70.0


def test_search_customers_includes_tags(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_customer(db_conn, tenant_id, uuid.uuid4(), "Jamal Benali", tags=Jsonb(["regular"]))

    with tenant_scope(db_conn, tenant_id):
        results = search_customers(db_conn, str(tenant_id), "jamal")

    assert results[0]["tags"] == ["regular"]


def test_fetch_customer_detail_returns_none_for_unknown_customer(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(uuid.uuid4()))

    assert detail is None


def test_fetch_customer_detail_returns_none_for_another_tenant_customer(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_customer_id = uuid.uuid4()
    _seed_customer(db_conn, other_tenant_id, other_customer_id, "Not mine")

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(other_customer_id))

    assert detail is None


def test_handle_get_customer_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")

    result = handle_get_customer_request(db_conn, _event(cognito_sub, f"/customers/{customer_id}"))

    assert result["statusCode"] == 200


def test_handle_get_customer_request_404_for_another_tenant_customer(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_customer_id = uuid.uuid4()
    _seed_customer(db_conn, other_tenant_id, other_customer_id, "Not mine")

    result = handle_get_customer_request(db_conn, _event(cognito_sub, f"/customers/{other_customer_id}"))

    assert result["statusCode"] == 404


def test_handle_update_customer_request_updates_provided_fields(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")

    result = handle_update_customer_request(
        db_conn,
        _event(
            cognito_sub,
            f"/customers/{customer_id}",
            method="PATCH",
            body='{"vip_note": "always tips well", "blocked": true, "tags": ["vip", "regular"]}',
        ),
    )

    assert result["statusCode"] == 200
    with tenant_scope(db_conn, tenant_id):
        detail = fetch_customer_detail(db_conn, str(tenant_id), str(customer_id))
    assert detail["vip_note"] == "always tips well"
    assert detail["blocked"] is True
    assert detail["tags"] == ["vip", "regular"]
    assert detail["display_name"] == "Jamal"


def test_handle_update_customer_request_rejects_empty_body(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")

    result = handle_update_customer_request(
        db_conn, _event(cognito_sub, f"/customers/{customer_id}", method="PATCH", body="{}")
    )

    assert result["statusCode"] == 400


def test_handle_update_customer_request_404_for_another_tenant_customer(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_customer_id = uuid.uuid4()
    _seed_customer(db_conn, other_tenant_id, other_customer_id, "Not mine")

    result = handle_update_customer_request(
        db_conn, _event(cognito_sub, f"/customers/{other_customer_id}", method="PATCH", body='{"notes": "x"}')
    )

    assert result["statusCode"] == 404


def test_handle_update_customer_request_updates_notes(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal", notes="old note")

    result = handle_update_customer_request(
        db_conn, _event(cognito_sub, f"/customers/{customer_id}", method="PATCH", body='{"notes": "prefers evenings"}')
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["notes"] == "prefers evenings"


def test_handle_update_customer_request_normalizes_tags(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")

    result = handle_update_customer_request(
        db_conn,
        _event(
            cognito_sub,
            f"/customers/{customer_id}",
            method="PATCH",
            body='{"tags": ["  vip ", "vip", "", "   ", "regular"]}',
        ),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["tags"] == ["vip", "regular"]


def test_handle_update_customer_request_rejects_non_list_tags(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")

    result = handle_update_customer_request(
        db_conn, _event(cognito_sub, f"/customers/{customer_id}", method="PATCH", body='{"tags": "vip"}')
    )

    assert result["statusCode"] == 400


def test_handle_update_customer_request_rejects_non_string_tag_entries(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")

    result = handle_update_customer_request(
        db_conn, _event(cognito_sub, f"/customers/{customer_id}", method="PATCH", body='{"tags": ["vip", 7]}')
    )

    assert result["statusCode"] == 400


def test_handle_update_customer_request_rejects_overlong_tag(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")

    overlong = "x" * 41
    result = handle_update_customer_request(
        db_conn, _event(cognito_sub, f"/customers/{customer_id}", method="PATCH", body=json.dumps({"tags": [overlong]}))
    )

    assert result["statusCode"] == 400


def test_handle_update_customer_request_rejects_non_string_notes(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")

    result = handle_update_customer_request(
        db_conn, _event(cognito_sub, f"/customers/{customer_id}", method="PATCH", body='{"notes": 42}')
    )

    assert result["statusCode"] == 400


# normalize_tags is a pure function - these run without a database.


def test_normalize_tags_trims_dedups_and_drops_empties():
    assert normalize_tags(["  vip ", "vip", "", "   ", "regular"]) == ["vip", "regular"]


def test_normalize_tags_rejects_non_string_entries():
    with pytest.raises(RequestError) as exc_info:
        normalize_tags(["vip", 7])
    assert exc_info.value.status_code == 400


def test_normalize_tags_rejects_a_bare_string():
    with pytest.raises(RequestError) as exc_info:
        normalize_tags("vip")
    assert exc_info.value.status_code == 400


def test_normalize_tags_rejects_an_overlong_tag():
    with pytest.raises(RequestError) as exc_info:
        normalize_tags(["x" * 41])
    assert exc_info.value.status_code == 400


def test_normalize_tags_caps_the_tag_count():
    with pytest.raises(RequestError) as exc_info:
        normalize_tags([f"tag-{i}" for i in range(21)])
    assert exc_info.value.status_code == 400


def test_search_customers_matches_display_name(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_customer(db_conn, tenant_id, uuid.uuid4(), "Jamal Benali")
    _seed_customer(db_conn, tenant_id, uuid.uuid4(), "Aicha Idrissi")

    with tenant_scope(db_conn, tenant_id):
        results = search_customers(db_conn, str(tenant_id), "jamal")

    assert [c["display_name"] for c in results] == ["Jamal Benali"]


def test_search_customers_matches_phone_number(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, %s, %s)",
            (customer_id, tenant_id, "+33612345678", "No Name"),
        )

    with tenant_scope(db_conn, tenant_id):
        results = search_customers(db_conn, str(tenant_id), "612345")

    assert [c["customer_id"] for c in results] == [str(customer_id)]


def test_search_customers_only_returns_its_own_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    _seed_customer(db_conn, tenant_id, uuid.uuid4(), "Jamal Mine")
    _seed_customer(db_conn, other_tenant_id, uuid.uuid4(), "Jamal Other")

    with tenant_scope(db_conn, tenant_id):
        results = search_customers(db_conn, str(tenant_id), "jamal")

    assert [c["display_name"] for c in results] == ["Jamal Mine"]


def test_handle_search_customers_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_customer(db_conn, tenant_id, uuid.uuid4(), "Jamal Benali")

    result = handle_search_customers_request(db_conn, _event(cognito_sub, "/customers", query={"search": "jamal"}))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert len(body["customers"]) == 1


def test_handle_search_customers_request_returns_empty_for_blank_query(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_customer(db_conn, tenant_id, uuid.uuid4(), "Jamal Benali")

    result = handle_search_customers_request(db_conn, _event(cognito_sub, "/customers", query={"search": "  "}))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["customers"] == []
