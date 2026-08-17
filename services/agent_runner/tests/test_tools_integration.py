"""Integration tests for tools.py + executor.py against a real Postgres
(see conftest.py). These exercise the code exactly as production will:
every DB touch goes through shared.db.tenant_scope, so passing tests
here also re-confirm RLS tenant isolation from the tool layer.
"""
import uuid
from datetime import date, datetime, time, timedelta, timezone

import pytest
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.executor import Executor
from agent_runner.tools import (
    ToolContext,
    ToolError,
    check_availability,
    complete_flow_step,
    create_tentative_booking,
    get_services,
    save_customer_detail,
    set_captured_data,
)


def _seed_tenant(conn, tenant_id, timezone_name="Europe/Paris", overbook_ratio=2):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, overbook_ratio) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            (tenant_id, "Chez Test", Jsonb(["fr", "en"]), "fr", timezone_name, overbook_ratio),
        )


def _seed_service(conn, tenant_id, service_id, duration_min=60, buffer_min=0, active=True):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, buffer_min, active) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            (
                service_id,
                tenant_id,
                Jsonb({"fr": {"name": "Massage", "desc": "desc"}}),
                duration_min,
                buffer_min,
                active,
            ),
        )


def _seed_availability(conn, tenant_id, weekday, start, end, service_id=None):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO availability_rules (id, tenant_id, weekday, start_time, end_time, service_id) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            (uuid.uuid4(), tenant_id, weekday, start, end, service_id),
        )


def _seed_flow_step(conn, tenant_id, order, key, data_captured, required=True):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            'INSERT INTO flow_steps (id, tenant_id, "order", key, data_captured, required, enabled) '
            "VALUES (%s, %s, %s, %s, %s, %s, true)",
            (uuid.uuid4(), tenant_id, order, key, Jsonb(data_captured), required),
        )


def _seed_customer(conn, tenant_id, customer_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number) VALUES (%s, %s, %s)",
            (customer_id, tenant_id, "+33600000001"),
        )


def _seed_conversation(conn, tenant_id, conversation_id, customer_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, %s)",
            (conversation_id, tenant_id, customer_id, "fr"),
        )


@pytest.fixture
def fixture_ids():
    return {
        "tenant_id": uuid.uuid4(),
        "service_id": uuid.uuid4(),
        "customer_id": uuid.uuid4(),
        "conversation_id": uuid.uuid4(),
    }


def _seed_basic(conn, ids, duration_min=60, buffer_min=0):
    _seed_tenant(conn, ids["tenant_id"])
    _seed_service(conn, ids["tenant_id"], ids["service_id"], duration_min=duration_min, buffer_min=buffer_min)
    _seed_availability(conn, ids["tenant_id"], weekday=0, start=time(9, 0), end=time(18, 0))
    _seed_customer(conn, ids["tenant_id"], ids["customer_id"])
    _seed_conversation(conn, ids["tenant_id"], ids["conversation_id"], ids["customer_id"])


def _ctx(conn, ids, active_language="fr"):
    return ToolContext(
        conn,
        str(ids["tenant_id"]),
        str(ids["conversation_id"]),
        str(ids["customer_id"]),
        active_language,
    )


def test_get_services_returns_active_services_in_active_language(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        result = get_services(ctx)
    assert len(result["services"]) == 1
    assert result["services"][0]["name"] == "Massage"


def test_get_services_only_sees_its_own_tenant(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    other_tenant_id = uuid.uuid4()
    other_service_id = uuid.uuid4()
    _seed_tenant(db_conn, other_tenant_id)
    _seed_service(db_conn, other_tenant_id, other_service_id)

    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        result = get_services(ctx)
    assert {s["service_id"] for s in result["services"]} == {str(fixture_ids["service_id"])}


def test_set_captured_data_completes_step_when_all_fields_present(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_flow_step(db_conn, fixture_ids["tenant_id"], 1, "lock_service", ["service_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        result = set_captured_data(
            ctx, step_key="lock_service", field="service_id", value=str(fixture_ids["service_id"])
        )
    assert result["step_complete"] is True
    assert "lock_service" in result["completed_steps"]


def test_set_captured_data_rejects_undeclared_field(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_flow_step(db_conn, fixture_ids["tenant_id"], 1, "lock_service", ["service_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])), pytest.raises(ToolError):
        set_captured_data(ctx, step_key="lock_service", field="not_declared", value="x")


def test_create_tentative_booking_refuses_when_required_step_missing(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_flow_step(db_conn, fixture_ids["tenant_id"], 1, "lock_service", ["service_id"], required=True)
    ctx = _ctx(db_conn, fixture_ids)
    starts_at = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])), pytest.raises(ToolError, match="lock_service"):
        create_tentative_booking(ctx, service_id=str(fixture_ids["service_id"]), starts_at=starts_at)


def test_create_tentative_booking_succeeds_once_required_steps_complete(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_flow_step(db_conn, fixture_ids["tenant_id"], 1, "lock_service", ["service_id"], required=True)
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        set_captured_data(ctx, step_key="lock_service", field="service_id", value=str(fixture_ids["service_id"]))

    starts_at = (datetime.now(timezone.utc) + timedelta(days=1)).replace(microsecond=0).isoformat()
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        result = create_tentative_booking(ctx, service_id=str(fixture_ids["service_id"]), starts_at=starts_at)
    assert result["state"] == "tentative"
    assert "reconfirm" in result["must_tell_customer"]


def _seed_default_flow(conn, tenant_id):
    """The onboarding-seeded flow: five steps, no data_captured anywhere -
    the exact shape every real tenant has."""
    _seed_flow_step(conn, tenant_id, 1, "greeting", None)
    _seed_flow_step(conn, tenant_id, 2, "propose_services", None)
    _seed_flow_step(conn, tenant_id, 3, "schedule", None)
    _seed_flow_step(conn, tenant_id, 4, "collect_details", None, required=False)
    _seed_flow_step(conn, tenant_id, 5, "confirmation_notice", None)


def _flow_state(conn, ids):
    return conn.execute(
        "SELECT current_step, completed_steps FROM conversations WHERE id = %s",
        (ids["conversation_id"],),
    ).fetchone()


def test_complete_flow_step_advances_a_dataless_step_and_derives_current_step(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_default_flow(db_conn, fixture_ids["tenant_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        result = complete_flow_step(ctx, step_key="greeting")
        stored = _flow_state(db_conn, fixture_ids)
    assert result["completed_steps"] == ["greeting"]
    assert result["current_step"] == "propose_services"
    assert stored == ("propose_services", ["greeting"])


def test_complete_flow_step_refuses_out_of_order_completion(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_default_flow(db_conn, fixture_ids["tenant_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])), pytest.raises(ToolError, match="greeting"):
        complete_flow_step(ctx, step_key="schedule")


def test_complete_flow_step_allows_skipping_an_optional_step(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_default_flow(db_conn, fixture_ids["tenant_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        for key in ("greeting", "propose_services", "schedule"):
            complete_flow_step(ctx, step_key=key)
        # collect_details is optional: completing confirmation_notice past it is fine
        result = complete_flow_step(ctx, step_key="confirmation_notice")
    assert result["current_step"] == "collect_details"
    assert "confirmation_notice" in result["completed_steps"]


def test_complete_flow_step_is_idempotent_for_an_already_done_step(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_default_flow(db_conn, fixture_ids["tenant_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        complete_flow_step(ctx, step_key="greeting")
        result = complete_flow_step(ctx, step_key="greeting")
    assert result["already_complete"] is True
    assert result["completed_steps"] == ["greeting"]
    assert result["current_step"] == "propose_services"


def test_complete_flow_step_refuses_unknown_step(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_default_flow(db_conn, fixture_ids["tenant_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])), pytest.raises(ToolError, match="unknown"):
        complete_flow_step(ctx, step_key="nonexistent")


def test_complete_flow_step_requires_declared_data_before_completing(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    _seed_flow_step(db_conn, fixture_ids["tenant_id"], 1, "lock_service", ["service_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])), pytest.raises(ToolError, match="service_id"):
        complete_flow_step(ctx, step_key="lock_service")


def test_set_captured_data_derives_current_step_instead_of_jumping_to_the_captured_step(db_conn, fixture_ids):
    # Early capture of later-step data must not move the conversation
    # forward past incomplete earlier steps.
    _seed_basic(db_conn, fixture_ids)
    _seed_flow_step(db_conn, fixture_ids["tenant_id"], 1, "greeting", None)
    _seed_flow_step(db_conn, fixture_ids["tenant_id"], 2, "lock_service", ["service_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        result = set_captured_data(
            ctx, step_key="lock_service", field="service_id", value=str(fixture_ids["service_id"])
        )
        stored = _flow_state(db_conn, fixture_ids)
    assert result["step_complete"] is True
    assert result["current_step"] == "greeting"
    assert stored[0] == "greeting"


def test_default_flow_can_reach_a_booking_end_to_end(db_conn, fixture_ids):
    # Regression for the flow deadlock: with the real seeded flow (no
    # data_captured anywhere) set_captured_data could never complete any
    # step, so create_tentative_booking refused forever.
    _seed_basic(db_conn, fixture_ids)
    _seed_default_flow(db_conn, fixture_ids["tenant_id"])
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        for key in ("greeting", "propose_services", "schedule"):
            complete_flow_step(ctx, step_key=key)
        starts_at = (datetime.now(timezone.utc) + timedelta(days=1)).replace(microsecond=0).isoformat()
        result = create_tentative_booking(ctx, service_id=str(fixture_ids["service_id"]), starts_at=starts_at)
    assert result["state"] == "tentative"
    assert "complete_flow_step" in result["must_tell_customer"]


def test_create_tentative_booking_refuses_past_datetime(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    ctx = _ctx(db_conn, fixture_ids)
    starts_at = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])), pytest.raises(ToolError, match="past"):
        create_tentative_booking(ctx, service_id=str(fixture_ids["service_id"]), starts_at=starts_at)


def test_check_availability_respects_weekly_template(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids, duration_min=30, buffer_min=0)
    ctx = _ctx(db_conn, fixture_ids)
    today = date.today()
    days_ahead = (0 - today.weekday()) % 7 or 7  # next Monday, never "today" (avoids now-cutoff flakiness)
    monday = today + timedelta(days=days_ahead)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        result = check_availability(
            ctx, service_id=str(fixture_ids["service_id"]), date_from=monday.isoformat(), date_to=monday.isoformat()
        )
    assert len(result["slots"]) > 0


def test_executor_rejects_unexpected_parameters(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    executor = Executor(
        db_conn, str(fixture_ids["tenant_id"]), str(fixture_ids["conversation_id"]), str(fixture_ids["customer_id"]), "fr"
    )
    result = executor(
        "check_availability",
        {
            "service_id": str(fixture_ids["service_id"]),
            "date_from": "2026-01-01",
            "date_to": "2026-01-01",
            "sneaky": "x",
        },
    )
    assert result.is_error is True
    assert "unexpected parameters" in result.content["error"]


def test_executor_rejects_unknown_tool(db_conn, fixture_ids):
    executor = Executor(
        db_conn, str(fixture_ids["tenant_id"]), str(fixture_ids["conversation_id"]), str(fixture_ids["customer_id"]), "fr"
    )
    result = executor("cancel_booking", {})
    assert result.is_error is True


def test_executor_only_returns_its_own_tenant_services(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, other_tenant_id)
    _seed_service(db_conn, other_tenant_id, uuid.uuid4())

    executor = Executor(
        db_conn, str(fixture_ids["tenant_id"]), str(fixture_ids["conversation_id"]), str(fixture_ids["customer_id"]), "fr"
    )
    result = executor("get_services", {})
    assert result.is_error is not True
    assert len(result.content["services"]) == 1


def test_save_customer_detail_sets_display_name(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        result = save_customer_detail(ctx, field="display_name", value="Jamal")
        row = db_conn.execute(
            "SELECT display_name FROM customers WHERE id = %s", (fixture_ids["customer_id"],)
        ).fetchone()
    assert result == {"field": "display_name", "value": "Jamal"}
    assert row[0] == "Jamal"


def test_save_customer_detail_appends_to_existing_notes(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])):
        save_customer_detail(ctx, field="notes", value="prefers evenings")
        result = save_customer_detail(ctx, field="notes", value="allergic to lavender oil")
        row = db_conn.execute("SELECT notes FROM customers WHERE id = %s", (fixture_ids["customer_id"],)).fetchone()
    assert result["value"] == "prefers evenings\nallergic to lavender oil"
    assert row[0] == "prefers evenings\nallergic to lavender oil"


def test_save_customer_detail_rejects_undeclared_field(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    ctx = _ctx(db_conn, fixture_ids)
    with tenant_scope(db_conn, str(fixture_ids["tenant_id"])), pytest.raises(ToolError):
        save_customer_detail(ctx, field="blocked", value="true")


def test_executor_save_customer_detail_only_touches_its_own_tenant_customer(db_conn, fixture_ids):
    _seed_basic(db_conn, fixture_ids)
    other_tenant_id = uuid.uuid4()
    other_customer_id = uuid.uuid4()
    _seed_tenant(db_conn, other_tenant_id)
    _seed_customer(db_conn, other_tenant_id, other_customer_id)

    executor = Executor(
        db_conn, str(fixture_ids["tenant_id"]), str(fixture_ids["conversation_id"]), str(fixture_ids["customer_id"]), "fr"
    )
    result = executor("save_customer_detail", {"field": "display_name", "value": "Jamal"})
    assert result.is_error is not True

    with tenant_scope(db_conn, str(other_tenant_id)):
        other_row = db_conn.execute(
            "SELECT display_name FROM customers WHERE id = %s", (other_customer_id,)
        ).fetchone()
    assert other_row[0] is None
