import pytest

from shared.language import LanguageGate, detect_language


def test_detects_within_candidate_set():
    assert detect_language("Bonjour, comment allez-vous ?", ["fr", "en", "es"]) == "fr"
    assert detect_language("Hello, how are you today?", ["fr", "en", "es"]) == "en"


def test_returns_none_for_unsupported_candidates():
    assert detect_language("hola", []) is None


def test_gate_rejects_default_language_outside_whitelist():
    with pytest.raises(ValueError):
        LanguageGate(whitelist=["fr", "es"], default_language="en")


def test_short_message_never_switches_active_language():
    gate = LanguageGate(whitelist=["fr", "es"], default_language="fr")
    assert gate.next_active_language("fr", "gracias") == "fr"


def test_sustained_whitelisted_message_switches_active_language():
    gate = LanguageGate(whitelist=["fr", "es"], default_language="fr")
    result = gate.next_active_language("fr", "Muchas gracias por tu ayuda hoy")
    assert result == "es"


def test_off_whitelist_language_never_changes_active_language():
    gate = LanguageGate(whitelist=["fr", "es"], default_language="fr")
    result = gate.next_active_language("fr", "Ich spreche heute kein Franzosisch mehr")
    assert result == "fr"


def test_matches_checks_outbound_language():
    gate = LanguageGate(whitelist=["fr", "en"], default_language="fr")
    assert gate.matches("Bonjour, votre rendez-vous est confirme", "fr")
    assert not gate.matches("Bonjour, votre rendez-vous est confirme", "en")
