import uuid
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.bedrock_client import ConverseResult
from agent_runner.drafts import approve, mark_sent, propose_new_time, regenerate, reject


class FakeConverseClient:
    def __init__(self, text: str):
        self._text = text
        self.calls: list[tuple] = []

    def call_with_tools(self, system_blocks, messages, tool_executor):
        self.calls.append((system_blocks, messages))
        return ConverseResult(text=self._text)


def _seed(conn, tenant_id, conversation_id, customer_id, booking_id, service_id, booking_state="confirmation_pending_approval"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, buffer_min, active) "
            "VALUES (%s, %s, %s, 60, 0, true)",
            (service_id, tenant_id, Jsonb({"fr": {"name": "Massage", "desc": "d"}})),
        )
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number) VALUES (%s, %s, '+33600000001')",
            (customer_id, tenant_id),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )
        conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, conversation_id, starts_at, ends_at, "
            "state, state_history, created_by) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'agent')",
            (
                booking_id, tenant_id, customer_id, service_id, conversation_id,
                datetime.now(timezone.utc) + timedelta(hours=1), datetime.now(timezone.utc) + timedelta(hours=2),
                booking_state, Jsonb([]),
            ),
        )


def _seed_draft(conn, tenant_id, conversation_id, booking_id, purpose="confirm_approve", status="pending_approval"):
    with tenant_scope(conn, tenant_id):
        draft_id = conn.execute(
            "INSERT INTO drafts (id, tenant_id, conversation_id, booking_id, purpose, versions, status) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s) RETURNING id",
            (tenant_id, conversation_id, booking_id, purpose, Jsonb([{"text": "brouillon initial", "source": "generated", "at": "2026-01-01T00:00:00Z"}]), status),
        ).fetchone()[0]
    return str(draft_id)


def _draft_row(conn, tenant_id, draft_id):
    with tenant_scope(conn, tenant_id):
        return conn.execute(
            "SELECT purpose, path_chosen, status, versions, final_text FROM drafts WHERE tenant_id = %s AND id = %s",
            (tenant_id, draft_id),
        ).fetchone()


def _booking_state(conn, tenant_id, booking_id):
    with tenant_scope(conn, tenant_id):
        return conn.execute(
            "SELECT state FROM bookings WHERE tenant_id = %s AND id = %s", (tenant_id, booking_id)
        ).fetchone()[0]


def _audit_entries(conn, tenant_id):
    with tenant_scope(conn, tenant_id):
        rows = conn.execute(
            "SELECT actor, action, entity, entity_id FROM audit_log WHERE tenant_id = %s ORDER BY created_at",
            (tenant_id,),
        ).fetchall()
    return [{"actor": r[0], "action": r[1], "entity": r[2], "entity_id": r[3]} for r in rows]


def test_approve_creates_a_new_pending_draft_and_discards_the_previous_one(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    previous_draft_id = _seed_draft(db_conn, tenant_id, conversation_id, booking_id)

    with tenant_scope(db_conn, tenant_id):
        result = approve(
            db_conn, FakeConverseClient("Parfait, votre rendez-vous est confirme !"), str(tenant_id),
            str(conversation_id), str(booking_id), [{"text": "system"}], "fr", previous_draft_id,
        )

        purpose, path_chosen, status, versions, _ = _draft_row(db_conn, tenant_id, result.draft_id)
        previous_status = _draft_row(db_conn, tenant_id, previous_draft_id)[2]

    assert purpose == "confirm_approve"
    assert path_chosen == "approve"
    assert status == "pending_approval"
    assert versions[0]["text"] == "Parfait, votre rendez-vous est confirme !"
    assert previous_status == "discarded"


def test_reject_creates_a_cancellation_draft(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)

    with tenant_scope(db_conn, tenant_id):
        result = reject(
            db_conn, FakeConverseClient("Desolee, nous ne pourrons pas vous recevoir."), str(tenant_id),
            str(conversation_id), str(booking_id), [{"text": "system"}], "fr",
        )
        purpose, path_chosen, _, _, _ = _draft_row(db_conn, tenant_id, result.draft_id)

    assert purpose == "confirm_reject"
    assert path_chosen == "reject"


def test_propose_new_time_records_the_proposed_slot(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    new_starts_at = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()

    with tenant_scope(db_conn, tenant_id):
        result = propose_new_time(
            db_conn, FakeConverseClient("Seriez-vous disponible demain a la meme heure ?"), str(tenant_id),
            str(conversation_id), str(booking_id), new_starts_at, [{"text": "system"}], "fr",
        )
        purpose, path_chosen, _, versions, _ = _draft_row(db_conn, tenant_id, result.draft_id)

    assert purpose == "propose_time"
    assert path_chosen == "propose"
    assert versions[0]["proposed_starts_at"] == new_starts_at


def test_regenerate_appends_a_version_without_creating_a_new_draft(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    draft_id = _seed_draft(db_conn, tenant_id, conversation_id, booking_id)

    client = FakeConverseClient("Version plus courte, comme demande.")
    with tenant_scope(db_conn, tenant_id):
        result = regenerate(db_conn, client, str(tenant_id), draft_id, "plus court", [{"text": "system"}], "fr")
        _, _, status, versions, _ = _draft_row(db_conn, tenant_id, draft_id)

    assert result.draft_id == draft_id
    assert status == "pending_approval"
    assert len(versions) == 2
    assert versions[-1]["text"] == "Version plus courte, comme demande."
    assert versions[-1]["source"] == "regenerated"
    assert versions[-1]["instruction"] == "plus court"
    # the instruction rides along in the prompt, but active_language is
    # never touched by this function - nothing here can flip it (section 6.2)
    assert "plus court" in client.calls[0][1][0]["content"][0]["text"]


def test_mark_sent_as_is_does_not_duplicate_the_last_version(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        result = approve(
            db_conn, FakeConverseClient("Parfait, confirme !"), str(tenant_id), str(conversation_id),
            str(booking_id), [{"text": "system"}], "fr",
        )
        mark_sent(db_conn, str(tenant_id), result.draft_id, "Parfait, confirme !")
        _, _, status, versions, final_text = _draft_row(db_conn, tenant_id, result.draft_id)

    assert status == "sent"
    assert final_text == "Parfait, confirme !"
    assert len(versions) == 1


def test_mark_sent_with_a_manual_edit_appends_an_edited_version(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        result = approve(
            db_conn, FakeConverseClient("Parfait, confirme !"), str(tenant_id), str(conversation_id),
            str(booking_id), [{"text": "system"}], "fr",
        )
        mark_sent(db_conn, str(tenant_id), result.draft_id, "Parfait, tout est confirme pour vous !")
        _, _, _, versions, final_text = _draft_row(db_conn, tenant_id, result.draft_id)

    assert final_text == "Parfait, tout est confirme pour vous !"
    assert len(versions) == 2
    assert versions[-1]["source"] == "edited"


def test_mark_sent_transitions_booking_per_path_approve(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        result = approve(
            db_conn, FakeConverseClient("Parfait !"), str(tenant_id), str(conversation_id), str(booking_id),
            [{"text": "system"}], "fr",
        )
        mark_sent(db_conn, str(tenant_id), result.draft_id, "Parfait !")

    assert _booking_state(db_conn, tenant_id, booking_id) == "confirmed"


def test_mark_sent_transitions_booking_per_path_reject(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        result = reject(
            db_conn, FakeConverseClient("Desolee !"), str(tenant_id), str(conversation_id), str(booking_id),
            [{"text": "system"}], "fr",
        )
        mark_sent(db_conn, str(tenant_id), result.draft_id, "Desolee !")

    assert _booking_state(db_conn, tenant_id, booking_id) == "cancelled"


def test_mark_sent_transitions_booking_per_path_propose(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    new_starts_at = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    with tenant_scope(db_conn, tenant_id):
        result = propose_new_time(
            db_conn, FakeConverseClient("Demain a la meme heure ?"), str(tenant_id), str(conversation_id),
            str(booking_id), new_starts_at, [{"text": "system"}], "fr",
        )
        mark_sent(db_conn, str(tenant_id), result.draft_id, "Demain a la meme heure ?")

    assert _booking_state(db_conn, tenant_id, booking_id) == "rescheduled_pending"


def test_mark_sent_writes_audit_entries_for_the_draft_and_the_booking(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        result = approve(
            db_conn, FakeConverseClient("Parfait !"), str(tenant_id), str(conversation_id), str(booking_id),
            [{"text": "system"}], "fr",
        )
        mark_sent(db_conn, str(tenant_id), result.draft_id, "Parfait !")
        entries = _audit_entries(db_conn, tenant_id)

    assert entries == [
        {"actor": "provider", "action": "draft_sent", "entity": "draft", "entity_id": uuid.UUID(result.draft_id)},
        {"actor": "provider", "action": "booking_approved", "entity": "booking", "entity_id": booking_id},
    ]


def test_mark_sent_on_a_draft_without_a_booking_only_writes_the_draft_audit_entry(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        draft_id = db_conn.execute(
            "INSERT INTO drafts (id, tenant_id, conversation_id, purpose, versions, status) "
            "VALUES (gen_random_uuid(), %s, %s, 'language_gate', %s, 'pending_approval') RETURNING id",
            (tenant_id, conversation_id, Jsonb([{"text": "attempted text", "source": "generated", "at": "2026-01-01T00:00:00Z"}])),
        ).fetchone()[0]
        mark_sent(db_conn, str(tenant_id), str(draft_id), "attempted text")
        entries = _audit_entries(db_conn, tenant_id)

    assert entries == [{"actor": "provider", "action": "draft_sent", "entity": "draft", "entity_id": draft_id}]


def test_mark_sent_on_a_draft_without_a_booking_does_not_error(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        draft_id = db_conn.execute(
            "INSERT INTO drafts (id, tenant_id, conversation_id, purpose, versions, status) "
            "VALUES (gen_random_uuid(), %s, %s, 'language_gate', %s, 'pending_approval') RETURNING id",
            (tenant_id, conversation_id, Jsonb([{"text": "attempted text", "source": "generated", "at": "2026-01-01T00:00:00Z"}])),
        ).fetchone()[0]
        mark_sent(db_conn, str(tenant_id), str(draft_id), "attempted text")
        _, _, status, _, final_text = _draft_row(db_conn, tenant_id, draft_id)

    assert status == "sent"
    assert final_text == "attempted text"
