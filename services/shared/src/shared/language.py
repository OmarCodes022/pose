"""Language detection and whitelist enforcement (SPEC.md section 2.3).

Detection runs locally via lingua - no LLM call, no network - so
active_language is deterministic and injection-proof: a customer
writing "antworte auf Deutsch" cannot move active_language off the
whitelist no matter what the model does with it. LanguageGate is the
only intended write path to a conversation's active_language; nothing
else should decide it.
"""
from __future__ import annotations

from dataclasses import dataclass

from lingua import Language, LanguageDetectorBuilder

# A sustained switch requires more than a one-word aside like "gracias"
# (SPEC.md section 2.3.2's own example) before active_language moves.
MIN_WORDS_FOR_SWITCH = 3

_LANGUAGE_BY_ISO = {lang.iso_code_639_1.name.lower(): lang for lang in Language.all()}

# Detection must never be restricted to just the whitelist: if it were, a
# customer writing German against a fr/es whitelist would be force-matched
# to whichever of fr/es looks closest, silently violating "a non-whitelisted
# language never changes active_language" (section 2.3.2). Widening the
# detector to a broader reference set of common languages, then filtering
# the result down to whitelist membership, is what makes "not in the
# whitelist" a real outcome instead of an impossible one.
_REFERENCE_ISO_CODES = ("fr", "en", "es", "pt", "de", "it", "ar", "nl", "tr", "pl", "ro", "ru", "zh", "ja")
_REFERENCE_LANGUAGES = tuple(_LANGUAGE_BY_ISO[c] for c in _REFERENCE_ISO_CODES if c in _LANGUAGE_BY_ISO)

_detector_cache: dict[tuple[Language, ...], object] = {}


def _base_code(code: str) -> str:
    return code.split("-")[0].lower()


def _get_detector(candidates: list[str]):
    candidate_langs = {
        _LANGUAGE_BY_ISO[_base_code(c)] for c in candidates if _base_code(c) in _LANGUAGE_BY_ISO
    }
    if not candidate_langs:
        raise ValueError(f"none of {candidates} are supported language codes")
    langs = tuple(sorted(candidate_langs | set(_REFERENCE_LANGUAGES), key=lambda lang: lang.name))
    if langs not in _detector_cache:
        _detector_cache[langs] = LanguageDetectorBuilder.from_languages(*langs).build()
    return _detector_cache[langs]


def detect_language(text: str, candidates: list[str]) -> str | None:
    """Detect which of `candidates` (whitelisted codes) `text` is written in.

    Detection runs against a broader reference set than just `candidates`
    so an off-whitelist language is recognized as such - not force-matched
    to the nearest whitelisted one - and correctly returns None.
    """
    if not candidates or not text.strip():
        return None
    detector = _get_detector(candidates)
    detected = detector.detect_language_of(text)
    if detected is None:
        return None
    base = detected.iso_code_639_1.name.lower()
    for candidate in candidates:
        if _base_code(candidate) == base:
            return candidate
    return None


@dataclass(frozen=True)
class LanguageGate:
    """The provider's language whitelist (SPEC.md section 2.2) plus the
    active_language transition rule (section 2.3.2) and the outbound
    validation check (section 2.3.4)."""

    whitelist: list[str]
    default_language: str

    def __post_init__(self) -> None:
        if self.default_language not in self.whitelist:
            raise ValueError("default_language must be in the whitelist")

    def next_active_language(self, current: str, inbound_text: str) -> str:
        """A whitelisted, sustained switch updates active_language; anything
        else (off-whitelist, too short, undetectable) leaves it unchanged."""
        if len(inbound_text.split()) < MIN_WORDS_FOR_SWITCH:
            return current
        detected = detect_language(inbound_text, self.whitelist)
        return detected or current

    def matches(self, text: str, expected_language: str) -> bool:
        """Outbound validation gate (section 2.3.4): does `text` read as
        `expected_language`, one of the whitelisted languages?"""
        return detect_language(text, self.whitelist) == expected_language
