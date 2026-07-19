"""Data & privacy (SPEC.md section 10.5): export everything the
tenant owns as one JSON document, and permanently delete it all.
Deletion requires the caller to type the tenant business_name back
exactly (server-verified, not just a client-side gate) since there is
no undo - every table lacks ON DELETE CASCADE from tenants on
purpose (SPEC.md section 8 posture: nothing happens implicitly), so
this function deletes children before parents itself, all inside one
transaction.
"""
from __future__ import annotations

import json
from typing import Any

import psycopg
from shared.audit import write_audit_log
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id


def _rows_as_dicts(rows: list[tuple[Any, ...]], columns: list[str]) -> list[dict[str, Any]]:
    result = []
    for row in rows:
        record = {}
        for column, value in zip(columns, row, strict=True):
            record[column] = value.isoformat() if hasattr(value, "isoformat") else value
        result.append(record)
    return result


def build_tenant_export(conn: psycopg.Connection, tenant_id: str) -> dict[str, Any]:
    with tenant_scope(conn, tenant_id):
        tenant_columns = [
            "id",
            "business_name",
            "owner_name",
            "app_locale",
            "languages",
            "default_language",
            "timezone",
            "confirmation_window_min",
            "approval_timeout_min",
            "approval_timeout_behavior",
            "overbook_ratio",
            "quiet_hours",
            "ai_personality",
            "ai_globally_paused",
        ]
        tenant_row = conn.execute(
            f"SELECT {', '.join(tenant_columns)} FROM tenants WHERE id = %s", (tenant_id,)
        ).fetchone()

        customer_columns = [
            "id",
            "phone_number",
            "display_name",
            "first_name",
            "tags",
            "notes",
            "blocked",
            "vip_note",
            "no_show_count",
            "expired_count",
            "visit_count",
        ]
        customer_rows = conn.execute(
            f"SELECT {', '.join(customer_columns)} FROM customers WHERE tenant_id = %s", (tenant_id,)
        ).fetchall()

        conversation_columns = ["id", "customer_id", "active_language", "ai_status", "current_step", "completed_steps"]
        conversation_rows = conn.execute(
            f"SELECT {', '.join(conversation_columns)} FROM conversations WHERE tenant_id = %s", (tenant_id,)
        ).fetchall()

        message_columns = ["id", "conversation_id", "author", "kind", "content", "sent_at"]
        message_rows = conn.execute(
            f"SELECT {', '.join(message_columns)} FROM messages WHERE tenant_id = %s ORDER BY sent_at", (tenant_id,)
        ).fetchall()

        booking_columns = ["id", "customer_id", "service_id", "conversation_id", "starts_at", "ends_at", "state"]
        booking_rows = conn.execute(
            f"SELECT {', '.join(booking_columns)} FROM bookings WHERE tenant_id = %s", (tenant_id,)
        ).fetchall()

        service_columns = ["id", "labels", "duration_min", "buffer_min", "price_min", "price_max", "ai_notes", "active"]
        service_rows = conn.execute(
            f"SELECT {', '.join(service_columns)} FROM services WHERE tenant_id = %s", (tenant_id,)
        ).fetchall()

        flow_step_columns = ["id", "order", "key", "goal", "instructions", "required", "data_captured", "enabled"]
        flow_step_rows = conn.execute(
            'SELECT id, "order", key, goal, instructions, required, data_captured, enabled '
            "FROM flow_steps WHERE tenant_id = %s",
            (tenant_id,),
        ).fetchall()

        rule_columns = ["id", "weekday", "start_time", "end_time", "service_id"]
        rule_rows = conn.execute(
            f"SELECT {', '.join(rule_columns)} FROM availability_rules WHERE tenant_id = %s", (tenant_id,)
        ).fetchall()

        exception_columns = ["id", "date_from", "date_to", "kind", "intervals"]
        exception_rows = conn.execute(
            f"SELECT {', '.join(exception_columns)} FROM availability_exceptions WHERE tenant_id = %s", (tenant_id,)
        ).fetchall()

    tenant_dict = dict(zip(tenant_columns, tenant_row, strict=True)) if tenant_row else None
    if tenant_dict:
        tenant_dict["id"] = str(tenant_dict["id"])

    return {
        "tenant": tenant_dict,
        "customers": _rows_as_dicts(customer_rows, customer_columns),
        "conversations": _rows_as_dicts(conversation_rows, conversation_columns),
        "messages": _rows_as_dicts(message_rows, message_columns),
        "bookings": _rows_as_dicts(booking_rows, booking_columns),
        "services": _rows_as_dicts(service_rows, service_columns),
        "flow_steps": _rows_as_dicts(flow_step_rows, flow_step_columns),
        "availability_rules": _rows_as_dicts(rule_rows, rule_columns),
        "availability_exceptions": _rows_as_dicts(exception_rows, exception_columns),
    }


def handle_export_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    export = build_tenant_export(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps(export, default=str)}


def delete_all_tenant_data(conn: psycopg.Connection, tenant_id: str, business_name: str) -> None:
    with tenant_scope(conn, tenant_id):
        # audit_log.tenant_id has no foreign key back to tenants on
        # purpose - the trail is meant to survive the very deletion it
        # records, so this write goes first, in the same transaction.
        write_audit_log(conn, tenant_id, "provider", "tenant_deleted", "tenant", tenant_id, before={"business_name": business_name})
        conn.execute("DELETE FROM drafts WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM messages WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM bookings WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM conversations WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM customers WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM flow_steps WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM availability_exceptions WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM availability_rules WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM services WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM push_tokens WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM wa_sessions WHERE tenant_id = %s", (tenant_id,))
        conn.execute("DELETE FROM tenants WHERE id = %s", (tenant_id,))


def handle_data_deletion_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    confirm_business_name = body.get("confirm_business_name")
    if not confirm_business_name:
        return {"statusCode": 400, "body": json.dumps({"error": "confirm_business_name is required"})}

    tenant_row = conn.execute("SELECT business_name FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    if tenant_row is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
    if confirm_business_name != tenant_row[0]:
        return {"statusCode": 400, "body": json.dumps({"error": "confirm_business_name does not match"})}

    delete_all_tenant_data(conn, tenant_id, confirm_business_name)
    return {"statusCode": 200, "body": json.dumps({"status": "deleted"})}
