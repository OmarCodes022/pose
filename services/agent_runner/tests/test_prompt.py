from agent_runner.prompt import (
    CustomerSheet,
    FlowState,
    ProviderProfile,
    ServiceSummary,
    assemble_system_blocks,
)


def _blocks():
    provider = ProviderProfile(
        business_name="Chez Aicha",
        owner_name="Aicha",
        tone_instructions="tutoie, chaleureuse",
        languages=["fr", "es"],
        default_language="fr",
    )
    services = ServiceSummary(services_text="Massage suedois - 60min - 70 EUR", horaires_text="Lun-Ven 10h-19h")
    flow = FlowState(
        flow_definition_text="1. greeting 2. propose_services 3. lock_service",
        current_step="propose_services",
        captured_data={"service_id": None},
        missing_required=["service_id", "datetime"],
    )
    customer = CustomerSheet(
        name="Jamal",
        notes="prefere le matin",
        tags=["vip"],
        booking_highlights="3 visites, 0 no-show",
        no_show_count=0,
    )
    return assemble_system_blocks(
        provider, services, flow, customer, active_language="fr", conversation_summary="a deja demande un massage"
    )


def test_platform_rules_come_first():
    blocks = _blocks()
    assert "never invent a price" in blocks[0]["text"]


def test_cache_point_immediately_follows_platform_rules():
    blocks = _blocks()
    assert blocks[1] == {"cachePoint": {"type": "default"}}


def test_language_constraint_is_the_last_block():
    blocks = _blocks()
    last_text = blocks[-1]["text"]
    assert "You reply ONLY in fr" in last_text


def test_section_order_matches_spec_7_2():
    blocks = _blocks()
    texts = [b["text"] for b in blocks if "text" in b]
    order_markers = [
        "never invent a price",  # platform rules
        "Provider: Chez Aicha",  # provider profile
        "Massage suedois",  # services
        "Conversation flow:",  # flow
        "Customer: Jamal",  # customer sheet
        "Conversation summary",  # older history
        "You reply ONLY in fr",  # language constraint, last
    ]
    positions = [next(i for i, t in enumerate(texts) if marker in t) for marker in order_markers]
    assert positions == sorted(positions)


def test_missing_required_steps_are_surfaced():
    blocks = _blocks()
    flow_text = next(b["text"] for b in blocks if "Conversation flow:" in b.get("text", ""))
    assert "service_id" in flow_text
    assert "datetime" in flow_text


def test_conversation_summary_omitted_when_absent():
    provider = ProviderProfile(
        business_name="Chez Aicha", owner_name=None, tone_instructions=None, languages=["fr"], default_language="fr"
    )
    services = ServiceSummary(services_text="none", horaires_text="none")
    flow = FlowState(flow_definition_text="none", current_step=None)
    customer = CustomerSheet(name=None, notes=None, tags=[], booking_highlights="none", no_show_count=0)
    blocks = assemble_system_blocks(provider, services, flow, customer, active_language="fr")
    texts = [b.get("text", "") for b in blocks]
    assert not any("Conversation summary" in t for t in texts)
