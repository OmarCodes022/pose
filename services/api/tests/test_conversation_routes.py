import json
import uuid
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.conversation_routes import (
    fetch_conversation_detail,
    handle_get_conversation_request,
    handle_list_conversations_request,
    list_conversations,
    tenant_ai_blocked,
)


def _seed_tenant(conn, tenant_id, business_address=None):
    # The gate needs street AND city; the single test arg fills both, so a
    # real value unblocks, None/blank blocks (matching the old behaviour).
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub, "
            "addr_street, addr_city) VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s, %s, %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub, business_address, business_address),
        )
    return cognito_sub


def _seed_service(conn, tenant_id, active=True):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, active) "
            "VALUES (gen_random_uuid(), %s, %s, 60, %s)",
            (tenant_id, Jsonb({"fr": {"name": "Massage"}}), active),
        )


def _seed_conversation(conn, tenant_id, conversation_id, customer_name, unread_count=0, ai_status="auto", last_message_at=None):
    customer_id = uuid.uuid4()
    # Unique phone number per customer - customers.phone_number is
    # UNIQUE(tenant_id, phone_number), and a fixed literal collides once
    # a test seeds more than one customer for the same tenant.
    phone_number = f"+336{str(uuid.uuid4().int)[:8]}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, %s, %s)",
            (customer_id, tenant_id, phone_number, customer_name),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, ai_status, unread_count, last_message_at) "
            "VALUES (%s, %s, %s, 'fr', %s, %s, %s)",
            (conversation_id, tenant_id, customer_id, ai_status, unread_count, last_message_at),
        )
    return customer_id


def _seed_flow_step(conn, tenant_id, order, key, required=True, enabled=True):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            'INSERT INTO flow_steps (id, tenant_id, "order", key, required, enabled) '
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s)",
            (tenant_id, order, key, required, enabled),
        )


def _insert_message(
    conn,
    tenant_id,
    conversation_id,
    content,
    sent_at,
    author="customer",
    kind="text",
    media_s3_key=None,
    status=None,
    media_duration_sec=None,
    media_filename=None,
):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, media_s3_key, "
            "status, media_duration_sec, media_filename, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
            (tenant_id, conversation_id, author, kind, content, media_s3_key, status, media_duration_sec, media_filename, sent_at),
        )


def _seed_draft(conn, tenant_id, conversation_id, text, purpose="confirm_approve", path_chosen=None, booking_id=None, status="pending_approval"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO drafts (id, tenant_id, conversation_id, booking_id, purpose, path_chosen, versions, status) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, %s)",
            (tenant_id, conversation_id, booking_id, purpose, path_chosen, Jsonb([{"text": text, "source": "generated", "at": "2026-01-01T00:00:00Z"}]), status),
        )


def _event(cognito_sub, path="/conversations"):
    return {"path": path, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}


def test_list_conversations_resolves_name_and_exposes_photo_url(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    now = datetime.now(timezone.utc)
    # No display_name override: only the WhatsApp push name + photo captured.
    customer_id = _seed_conversation(db_conn, tenant_id, conversation_id, None, last_message_at=now)
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "UPDATE customers SET wa_name = %s, photo_url = %s WHERE tenant_id = %s AND id = %s",
            ("Sofia", "https://pps/sofia.jpg", tenant_id, customer_id),
        )

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    # The Inbox row name falls through to the push name, and the avatar photo
    # rides along on the summary.
    assert result[0]["customer_name"] == "Sofia"
    assert result[0]["photo_url"] == "https://pps/sofia.jpg"


def test_list_conversations_returns_customer_name_and_last_message(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    now = datetime.now(timezone.utc)
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal", unread_count=2, last_message_at=now)
    _insert_message(db_conn, tenant_id, conversation_id, "salut, dispo demain ?", now - timedelta(minutes=5))
    _insert_message(db_conn, tenant_id, conversation_id, "dispo a 15h ?", now)

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert len(result) == 1
    assert result[0]["customer_name"] == "Jamal"
    assert result[0]["last_message_preview"] == "dispo a 15h ?"
    assert result[0]["unread_count"] == 2
    assert result[0]["ai_status"] == "auto"


def test_list_conversations_exposes_last_message_from_me_and_status_when_ours(db_conn):
    # Inbox ticks (issue #5): the LAST message was ours (an AI 'agent' reply) and
    # WhatsApp reported it delivered - the row must say from_me + the tick state.
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    now = datetime.now(timezone.utc)
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal", last_message_at=now)
    _insert_message(db_conn, tenant_id, conversation_id, "salut", now - timedelta(minutes=5), author="customer")
    _insert_message(db_conn, tenant_id, conversation_id, "bonjour !", now, author="agent", status="delivered")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert result[0]["last_message_from_me"] is True
    assert result[0]["last_message_status"] == "delivered"


def test_list_conversations_last_message_from_customer_has_no_status(db_conn):
    # A customer's inbound last message is not ours: from_me False, status None
    # even though the column is nullable and unset for inbound messages.
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    now = datetime.now(timezone.utc)
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal", last_message_at=now)
    _insert_message(db_conn, tenant_id, conversation_id, "vous etes ouvert ?", now, author="customer")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert result[0]["last_message_from_me"] is False
    assert result[0]["last_message_status"] is None


def test_list_conversations_exposes_voice_note_duration_and_document_filename(db_conn):
    # Inbox media preview (issue #10): a voice-note last message carries its
    # duration; a document last message carries its file name.
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    now = datetime.now(timezone.utc)
    audio_conv, doc_conv = uuid.uuid4(), uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, audio_conv, "Voice", last_message_at=now)
    _seed_conversation(db_conn, tenant_id, doc_conv, "Doc", last_message_at=now - timedelta(minutes=1))
    _insert_message(db_conn, tenant_id, audio_conv, "", now, kind="audio", media_s3_key="k1", media_duration_sec=7)
    _insert_message(db_conn, tenant_id, doc_conv, "", now - timedelta(minutes=1), kind="document", media_s3_key="k2", media_filename="devis.pdf")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    by_id = {r["conversation_id"]: r for r in result}
    audio_row = by_id[str(audio_conv)]
    doc_row = by_id[str(doc_conv)]
    assert (audio_row["last_message_kind"], audio_row["last_message_duration_sec"], audio_row["last_message_filename"]) == ("audio", 7, None)
    assert (doc_row["last_message_kind"], doc_row["last_message_duration_sec"], doc_row["last_message_filename"]) == ("document", None, "devis.pdf")


def test_list_conversations_is_tenant_scoped_not_wa_session_number_scoped(db_conn):
    # Issue #11: after the owner switches WhatsApp numbers, past conversations
    # must still list. The list is scoped ONLY by tenant_id - never by the
    # current wa_sessions.phone_number - so conversations with customers from a
    # previous number era all remain. This guards against a regression that
    # would filter the Inbox by the currently linked number.
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    now = datetime.now(timezone.utc)
    old_conv, new_conv = uuid.uuid4(), uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, old_conv, "From old number", last_message_at=now - timedelta(days=3))
    _seed_conversation(db_conn, tenant_id, new_conv, "From new number", last_message_at=now)
    with tenant_scope(db_conn, tenant_id):
        # The tenant is currently linked to a brand-new WhatsApp number; the old
        # conversations predate it and their customers are unrelated to it.
        db_conn.execute(
            "INSERT INTO wa_sessions (tenant_id, phone_number, status) VALUES (%s, '+33600000021', 'linked')",
            (tenant_id,),
        )
        result = list_conversations(db_conn, str(tenant_id))

    listed = {r["conversation_id"] for r in result}
    assert str(old_conv) in listed
    assert str(new_conv) in listed


def test_list_conversations_includes_phone_number_and_tags(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    customer_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name, tags) "
            "VALUES (%s, %s, '+33612345678', 'Jamal', %s)",
            (customer_id, tenant_id, Jsonb(["regular"])),
        )
        db_conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, last_message_at) "
            "VALUES (%s, %s, %s, 'fr', now())",
            (conversation_id, tenant_id, customer_id),
        )

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert result[0]["phone_number"] == "+33612345678"
    assert result[0]["tags"] == ["regular"]


def test_list_conversations_orders_most_recent_first(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    now = datetime.now(timezone.utc)
    older_id, newer_id = uuid.uuid4(), uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, older_id, "Older", last_message_at=now - timedelta(hours=1))
    _seed_conversation(db_conn, tenant_id, newer_id, "Newer", last_message_at=now)

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert [c["customer_name"] for c in result] == ["Newer", "Older"]


def test_list_conversations_only_returns_this_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    _seed_conversation(db_conn, tenant_id, uuid.uuid4(), "Mine")
    _seed_conversation(db_conn, other_tenant_id, uuid.uuid4(), "Not mine")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert [c["customer_name"] for c in result] == ["Mine"]


def test_handle_list_conversations_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_conversation(db_conn, tenant_id, uuid.uuid4(), "Jamal")

    result = handle_list_conversations_request(db_conn, _event(cognito_sub))

    assert result["statusCode"] == 200


def test_handle_list_conversations_request_rejects_unauthenticated(db_conn):
    event = _event(cognito_sub=None)
    event["requestContext"] = {}
    result = handle_list_conversations_request(db_conn, event)
    assert result["statusCode"] == 401


def test_handle_list_conversations_request_rejects_unlinked_user(db_conn):
    result = handle_list_conversations_request(db_conn, _event("no-such-sub"))
    assert result["statusCode"] == 403


def test_list_conversations_flags_default_false(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_conversation(db_conn, tenant_id, uuid.uuid4(), "Jamal")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    row = result[0]
    assert row["pinned"] is False
    assert row["muted"] is False
    assert row["archived"] is False
    assert row["unread_marked"] is False
    assert row["needs_approval"] is False


def test_list_conversations_returns_the_stored_flags(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "UPDATE conversations SET pinned = true, muted = true, archived = true, unread_marked = true "
            "WHERE id = %s",
            (conversation_id,),
        )

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    row = result[0]
    assert row["pinned"] is True
    assert row["muted"] is True
    assert row["archived"] is True
    assert row["unread_marked"] is True


def test_list_conversations_needs_approval_with_pending_draft_when_ai_ready(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id, business_address="12 rue de la Paix, Paris")
    _seed_service(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    quiet_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, quiet_id, "Camille")
    _seed_draft(db_conn, tenant_id, conversation_id, "Parfait, je confirme !")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    by_name = {row["customer_name"]: row for row in result}
    assert by_name["Jamal"]["needs_approval"] is True
    # only the conversation with the pending draft flags, not its neighbors
    assert by_name["Camille"]["needs_approval"] is False


def test_list_conversations_needs_approval_ignores_resolved_drafts(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id, business_address="12 rue de la Paix, Paris")
    _seed_service(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _seed_draft(db_conn, tenant_id, conversation_id, "deja envoye", status="sent")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert result[0]["needs_approval"] is False


def test_list_conversations_needs_approval_false_when_no_active_service(db_conn):
    # The posé blocked-AI gate: a pending draft must NOT surface as
    # needs_approval while the tenant has no active service.
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id, business_address="12 rue de la Paix, Paris")
    _seed_service(db_conn, tenant_id, active=False)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _seed_draft(db_conn, tenant_id, conversation_id, "Parfait, je confirme !")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert result[0]["needs_approval"] is False


def test_list_conversations_needs_approval_false_when_no_address(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)  # no business_address
    _seed_service(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _seed_draft(db_conn, tenant_id, conversation_id, "Parfait, je confirme !")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert result[0]["needs_approval"] is False


def test_tenant_ai_blocked_requires_an_active_service_and_an_address(db_conn):
    ready_id, no_service_id, no_address_id, blank_address_id = (uuid.uuid4() for _ in range(4))
    _seed_tenant(db_conn, ready_id, business_address="12 rue de la Paix, Paris")
    _seed_service(db_conn, ready_id)
    _seed_tenant(db_conn, no_service_id, business_address="12 rue de la Paix, Paris")
    _seed_tenant(db_conn, no_address_id)
    _seed_service(db_conn, no_address_id)
    # whitespace-only counts as no address, not as configured
    _seed_tenant(db_conn, blank_address_id, business_address="   ")
    _seed_service(db_conn, blank_address_id)

    for tenant_id, expected in [(ready_id, False), (no_service_id, True), (no_address_id, True), (blank_address_id, True)]:
        with tenant_scope(db_conn, tenant_id):
            assert tenant_ai_blocked(db_conn, str(tenant_id)) is expected


def test_fetch_conversation_detail_returns_messages_in_order_and_no_pending_draft(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    now = datetime.now(timezone.utc)
    customer_id = _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _insert_message(db_conn, tenant_id, conversation_id, "salut", now - timedelta(minutes=5), author="customer")
    _insert_message(db_conn, tenant_id, conversation_id, "bonjour !", now, author="agent")

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(conversation_id))

    assert detail["customer_id"] == str(customer_id)
    assert detail["customer_name"] == "Jamal"
    assert detail["ai_status"] == "auto"
    assert [m["content"] for m in detail["messages"]] == ["salut", "bonjour !"]
    assert [m["edited"] for m in detail["messages"]] == [False, False]
    assert detail["pending_draft"] is None


def test_fetch_conversation_detail_exposes_edited_flag(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _insert_message(db_conn, tenant_id, conversation_id, "bonjour !", datetime.now(timezone.utc), author="provider")
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "UPDATE messages SET edited = true WHERE conversation_id = %s AND tenant_id = %s",
            (conversation_id, tenant_id),
        )

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(conversation_id))

    assert [m["edited"] for m in detail["messages"]] == [True]


def test_fetch_conversation_detail_exposes_status_quoted_and_reactions(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    now = datetime.now(timezone.utc)

    customer_msg = uuid.uuid4()
    agent_msg = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, wa_message_id, sent_at) "
            "VALUES (%s, %s, %s, 'customer', 'text', 'dispo demain ?', 'wa-cust', %s)",
            (customer_msg, tenant_id, conversation_id, now - timedelta(minutes=5)),
        )
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, wa_message_id, "
            "status, quoted_wa_message_id, sent_at) "
            "VALUES (%s, %s, %s, 'agent', 'text', 'oui 15h', 'wa-agent', 'delivered', 'wa-cust', %s)",
            (agent_msg, tenant_id, conversation_id, now),
        )
        db_conn.execute(
            "INSERT INTO message_reactions (tenant_id, message_id, actor, emoji) VALUES (%s, %s, 'customer', '❤️')",
            (tenant_id, agent_msg),
        )

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(conversation_id))

    by_id = {m["message_id"]: m for m in detail["messages"]}
    agent = by_id[str(agent_msg)]
    assert agent["status"] == "delivered"
    assert agent["quoted_wa_message_id"] == "wa-cust"
    assert agent["reactions"] == [{"actor": "customer", "emoji": "❤️"}]
    # a message with no reactions gets an empty list, not null
    assert by_id[str(customer_msg)]["reactions"] == []
    assert by_id[str(customer_msg)]["status"] is None


def test_fetch_conversation_detail_includes_pending_draft(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal", ai_status="paused")
    _seed_draft(db_conn, tenant_id, conversation_id, "Parfait, merci de votre confirmation !")

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(conversation_id))

    assert detail["pending_draft"]["text"] == "Parfait, merci de votre confirmation !"
    assert detail["pending_draft"]["purpose"] == "confirm_approve"
    assert detail["pending_draft"]["path_chosen"] is None


def test_fetch_conversation_detail_ignores_non_pending_drafts(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _seed_draft(db_conn, tenant_id, conversation_id, "deja envoye", status="sent")

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(conversation_id))

    assert detail["pending_draft"] is None


def test_fetch_conversation_detail_presigns_media_url_when_a_message_has_media(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _insert_message(
        db_conn, tenant_id, conversation_id, "", datetime.now(timezone.utc), kind="image", media_s3_key="tenants/t1/inbound/wa1"
    )

    presigned = []

    def fake_presign_get(key):
        presigned.append(key)
        return f"https://example.test/{key}"

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(conversation_id), fake_presign_get)

    assert presigned == ["tenants/t1/inbound/wa1"]
    assert detail["messages"][0]["kind"] == "image"
    assert detail["messages"][0]["media_url"] == "https://example.test/tenants/t1/inbound/wa1"


def test_fetch_conversation_detail_media_url_is_none_without_a_presigner(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _insert_message(
        db_conn, tenant_id, conversation_id, "", datetime.now(timezone.utc), kind="image", media_s3_key="tenants/t1/inbound/wa1"
    )

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(conversation_id))

    assert detail["messages"][0]["media_url"] is None


def test_fetch_conversation_detail_returns_none_for_unknown_conversation(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(uuid.uuid4()))

    assert detail is None


def test_fetch_conversation_detail_returns_none_for_another_tenant_conversation(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id, "Not mine")

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(other_conversation_id))

    assert detail is None


def test_fetch_conversation_detail_includes_flow_progress(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    _seed_flow_step(db_conn, tenant_id, 1, "greeting")
    _seed_flow_step(db_conn, tenant_id, 2, "propose_services")
    _seed_flow_step(db_conn, tenant_id, 3, "schedule", enabled=False)
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "UPDATE conversations SET current_step = 'propose_services', completed_steps = %s WHERE id = %s",
            (Jsonb(["greeting"]), conversation_id),
        )

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_conversation_detail(db_conn, str(tenant_id), str(conversation_id))

    assert detail["flow_progress"]["current_step"] == "propose_services"
    assert detail["flow_progress"]["completed_steps"] == ["greeting"]
    assert detail["flow_progress"]["steps"] == [
        {"key": "greeting", "required": True},
        {"key": "propose_services", "required": True},
    ]


def test_handle_get_conversation_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_get_conversation_request(db_conn, _event(cognito_sub, path=f"/conversations/{conversation_id}"))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["customer_name"] == "Jamal"


def test_handle_get_conversation_request_404_for_unknown_conversation(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_get_conversation_request(db_conn, _event(cognito_sub, path=f"/conversations/{uuid.uuid4()}"))

    assert result["statusCode"] == 404


def test_handle_get_conversation_request_404_for_another_tenant_conversation(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id, "Not mine")

    result = handle_get_conversation_request(db_conn, _event(cognito_sub, path=f"/conversations/{other_conversation_id}"))

    assert result["statusCode"] == 404


def test_handle_get_conversation_request_404_for_unmatched_route(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_get_conversation_request(db_conn, _event(cognito_sub, path="/conversations/x/extra"))

    assert result["statusCode"] == 404
