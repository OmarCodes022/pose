"""Customer sheet endpoints (SPEC.md section 10.3 CRM): detail with
booking history, provider overrides (tags, notes, VIP note, block),
and a name/phone search used by the section 10.4 calendar's new-
booking customer picker. Same tenant-resolution posture as every
other route.
"""
from __future__ import annotations

import json
import re
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id

_CUSTOMER_DETAIL_PATTERN = re.compile(r"^/customers/(?P<customer_id>[^/]+)$")

_PATCHABLE_FIELDS = {"display_name", "tags", "notes", "vip_note", "blocked"}


def resolved_name_sql(alias: str = "") -> str:
    """SQL for the shown contact name, resolving the precedence server-side:
    the owner's manual override (display_name) wins, else their saved contact
    name (contact_name), else the WhatsApp push name (wa_name), else the legacy
    first_name, else the phone number. NULLIF drops a blank override so a cleared
    name falls through. `alias` is the customers-table alias ("c"), "" for none.
    Shared with conversation_routes so the Inbox / chat header / contact sheet
    all resolve the same name.
    """
    p = f"{alias}." if alias else ""
    return (
        f"COALESCE(NULLIF({p}display_name, ''), NULLIF({p}contact_name, ''), "
        f"NULLIF({p}wa_name, ''), NULLIF({p}first_name, ''), {p}phone_number)"
    )

# Sanity caps for the contact sheet's editable tag chips - generous for a
# hand-typed label, tight enough that a runaway client can't bloat rows.
_MAX_TAGS = 20
_MAX_TAG_LENGTH = 40


def normalize_tags(value: Any) -> list[str]:
    """Contact-sheet tags: strings only, trimmed, empties dropped, first
    occurrence wins on duplicates, capped in count and length. Raises
    RequestError(400) on anything that is not a list of strings.
    """
    if not isinstance(value, list) or not all(isinstance(tag, str) for tag in value):
        raise RequestError(400, "tags must be a list of strings")
    normalized: list[str] = []
    for tag in value:
        tag = tag.strip()
        if not tag or tag in normalized:
            continue
        if len(tag) > _MAX_TAG_LENGTH:
            raise RequestError(400, f"tags must be at most {_MAX_TAG_LENGTH} characters")
        normalized.append(tag)
    if len(normalized) > _MAX_TAGS:
        raise RequestError(400, f"at most {_MAX_TAGS} tags allowed")
    return normalized


def fetch_customer_detail(conn: psycopg.Connection, tenant_id: str, customer_id: str) -> dict[str, Any] | None:
    customer_row = conn.execute(
        "SELECT id, display_name, phone_number, tags, notes, vip_note, blocked, "
        "no_show_count, expired_count, visit_count, created_at, "
        f"photo_url, wa_name, contact_name, {resolved_name_sql()} AS resolved_name "
        "FROM customers WHERE tenant_id = %s AND id = %s",
        (tenant_id, customer_id),
    ).fetchone()
    if customer_row is None:
        return None
    (
        row_id,
        display_name,
        phone_number,
        tags,
        notes,
        vip_note,
        blocked,
        no_show_count,
        expired_count,
        visit_count,
        created_at,
        photo_url,
        wa_name,
        contact_name,
        resolved_name,
    ) = customer_row

    tenant_row = conn.execute("SELECT default_language FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    default_language = tenant_row[0] if tenant_row else None

    # The customer's language is per-conversation (there is no customers.
    # active_language column); surface the most recent conversation's so the
    # design's "FR ·" locale prefix has a source. Falls back to the tenant
    # default for a contact with no conversation yet.
    # id rides along so the contact sheet's "Open chat" can reach the thread
    # from stacks that did not start at the inbox (e.g. calendar).
    lang_row = conn.execute(
        "SELECT active_language, id FROM conversations WHERE tenant_id = %s AND customer_id = %s "
        "ORDER BY last_message_at DESC NULLS LAST, created_at DESC LIMIT 1",
        (tenant_id, customer_id),
    ).fetchone()
    active_language = lang_row[0] if lang_row else default_language
    conversation_id = str(lang_row[1]) if lang_row else None

    booking_rows = conn.execute(
        "SELECT b.id, s.labels, s.price_min, s.price_max, b.starts_at, b.ends_at, b.state, b.addr "
        "FROM bookings b JOIN services s ON s.id = b.service_id AND s.tenant_id = b.tenant_id "
        "WHERE b.tenant_id = %s AND b.customer_id = %s ORDER BY b.starts_at DESC",
        (tenant_id, customer_id),
    ).fetchall()
    bookings = []
    for booking_id, labels, price_min, price_max, starts_at, ends_at, state, addr in booking_rows:
        label = (labels or {}).get(default_language) or next(iter((labels or {}).values()), {})
        bookings.append(
            {
                "booking_id": str(booking_id),
                "service_name": label.get("name"),
                # numeric comes back as Decimal; float keeps it JSON-serializable
                # and the app formats the "70 €" display itself.
                "price_min": float(price_min) if price_min is not None else None,
                "price_max": float(price_max) if price_max is not None else None,
                "starts_at": starts_at.isoformat(),
                "ends_at": ends_at.isoformat(),
                "state": state,
                # The address the booking was confirmed with (null = use the
                # current studio address). Drives the history "PREVIOUS" chip.
                "addr": addr,
            }
        )

    return {
        "customer_id": str(row_id),
        # display_name stays the RAW manual override (nullable) so the contact
        # sheet's rename edits/clears it directly. resolved_name is what to SHOW.
        "display_name": display_name,
        # The name to display, precedence resolved server-side (override ->
        # saved contact name -> WhatsApp push name -> first_name -> number).
        "resolved_name": resolved_name,
        # WhatsApp-captured identity for the avatar: the profile-photo URL (null
        # when the contact has no photo -> the app draws the silhouette), plus
        # the raw push name / saved contact name behind the resolved name.
        "photo_url": photo_url,
        "wa_name": wa_name,
        "contact_name": contact_name,
        "phone_number": phone_number,
        "active_language": active_language,
        "conversation_id": conversation_id,
        "tags": list(tags or []),
        "notes": notes,
        "vip_note": vip_note,
        "blocked": blocked,
        "no_show_count": no_show_count,
        "expired_count": expired_count,
        "visit_count": visit_count,
        "created_at": created_at.isoformat() if created_at else None,
        "bookings": bookings,
    }


def search_customers(conn: psycopg.Connection, tenant_id: str, query: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT id, display_name, phone_number, tags FROM customers "
        "WHERE tenant_id = %s AND (display_name ILIKE %s OR phone_number ILIKE %s) "
        "ORDER BY display_name NULLS LAST LIMIT 20",
        (tenant_id, f"%{query}%", f"%{query}%"),
    ).fetchall()
    return [
        {
            "customer_id": str(customer_id),
            "display_name": display_name,
            "phone_number": phone_number,
            # tags feed the REGULAR/VIP badges on the picker rows.
            "tags": list(tags or []),
        }
        for customer_id, display_name, phone_number, tags in rows
    ]


def handle_search_customers_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    query = (event.get("queryStringParameters") or {}).get("search") or ""
    if not query.strip():
        return {"statusCode": 200, "body": json.dumps({"customers": []})}

    with tenant_scope(conn, tenant_id):
        customers = search_customers(conn, tenant_id, query.strip())
    return {"statusCode": 200, "body": json.dumps({"customers": customers})}


def handle_get_customer_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _CUSTOMER_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        detail = fetch_customer_detail(conn, tenant_id, match.group("customer_id"))

    # Unknown and cross-tenant look identical here (RLS already filters
    # it out of the query) - both a plain 404, never a 403 that would
    # confirm the id.
    if detail is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
    return {"statusCode": 200, "body": json.dumps(detail)}


def handle_update_customer_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _CUSTOMER_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    updates = {field: body[field] for field in _PATCHABLE_FIELDS if field in body}
    if not updates:
        return {"statusCode": 400, "body": json.dumps({"error": "no updatable fields provided"})}
    if "tags" in updates:
        try:
            updates["tags"] = normalize_tags(updates["tags"])
        except RequestError as exc:
            return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}
    if "notes" in updates and not isinstance(updates["notes"], str):
        return {"statusCode": 400, "body": json.dumps({"error": "notes must be a string"})}

    customer_id = match.group("customer_id")
    assignments = ", ".join(f"{field} = %s" for field in updates)
    values = [Jsonb(value) if field == "tags" else value for field, value in updates.items()]

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            f"UPDATE customers SET {assignments} WHERE tenant_id = %s AND id = %s RETURNING id",
            (*values, tenant_id, customer_id),
        ).fetchone()
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        detail = fetch_customer_detail(conn, tenant_id, customer_id)

    return {"statusCode": 200, "body": json.dumps(detail)}
