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


def _flow_text(flow):
    provider = ProviderProfile(
        business_name="Chez Aicha", owner_name=None, tone_instructions=None, languages=["fr"], default_language="fr"
    )
    services = ServiceSummary(services_text="none", horaires_text="none")
    customer = CustomerSheet(name=None, notes=None, tags=[], booking_highlights="none", no_show_count=0)
    blocks = assemble_system_blocks(provider, services, flow, customer, active_language="fr")
    return next(b["text"] for b in blocks if "Conversation flow:" in b.get("text", ""))


def test_flow_block_states_the_current_step_and_the_no_repeat_contract():
    text = _flow_text(
        FlowState(
            flow_definition_text="1. greeting [DONE]\n2. propose_services [CURRENT]",
            current_step="propose_services",
            completed_steps=["greeting"],
        )
    )
    assert "Current step: propose_services" in text
    assert "Steps already done: greeting" in text
    assert "NEVER redo a step marked DONE" in text
    assert "no second greeting" in text
    assert "complete_flow_step" in text
    assert "strictly in the order listed" in text


def test_flow_block_handles_a_fully_completed_flow():
    text = _flow_text(
        FlowState(
            flow_definition_text="1. greeting [DONE]",
            current_step=None,
            completed_steps=["greeting"],
        )
    )
    assert "Current step: none (every configured step is already done)" in text


def _provider_block(blocks):
    return next(b["text"] for b in blocks if "Provider:" in b.get("text", ""))


def test_public_address_is_included_in_context():
    provider = ProviderProfile(
        business_name="Chez Aicha", owner_name=None, tone_instructions=None, languages=["fr"], default_language="fr",
        address_visibility="public", business_address="12 rue de la Paix, Paris", access_info="Code porte 1234, 2e etage",
    )
    services = ServiceSummary(services_text="none", horaires_text="none")
    flow = FlowState(flow_definition_text="none", current_step=None)
    customer = CustomerSheet(name=None, notes=None, tags=[], booking_highlights="none", no_show_count=0)
    text = _provider_block(assemble_system_blocks(provider, services, flow, customer, active_language="fr"))
    assert "12 rue de la Paix, Paris" in text
    assert "Code porte 1234, 2e etage" in text
    assert "may share the business address" in text


def test_private_address_is_withheld_from_context():
    provider = ProviderProfile(
        business_name="Chez Aicha", owner_name=None, tone_instructions=None, languages=["fr"], default_language="fr",
        address_visibility="private", business_address="12 rue de la Paix, Paris", access_info="Code porte 1234",
    )
    services = ServiceSummary(services_text="none", horaires_text="none")
    flow = FlowState(flow_definition_text="none", current_step=None)
    customer = CustomerSheet(name=None, notes=None, tags=[], booking_highlights="none", no_show_count=0)
    text = _provider_block(assemble_system_blocks(provider, services, flow, customer, active_language="fr"))
    assert "12 rue de la Paix" not in text
    assert "1234" not in text
    assert "Do NOT share" in text
    assert "automatically once their booking is confirmed" in text


def test_public_mode_with_no_address_still_withholds():
    provider = ProviderProfile(
        business_name="Chez Aicha", owner_name=None, tone_instructions=None, languages=["fr"], default_language="fr",
        address_visibility="public", business_address=None,
    )
    services = ServiceSummary(services_text="none", horaires_text="none")
    flow = FlowState(flow_definition_text="none", current_step=None)
    customer = CustomerSheet(name=None, notes=None, tags=[], booking_highlights="none", no_show_count=0)
    text = _provider_block(assemble_system_blocks(provider, services, flow, customer, active_language="fr"))
    assert "Do NOT share" in text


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
