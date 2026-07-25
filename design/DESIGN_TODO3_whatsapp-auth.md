# DESIGN_TODO3 — Track A: WhatsApp connection + Login + Onboarding

Branch: `worktree-agent-a33ce9fb1ddf19b5d` (worktree). NOT merged.
Screens owned: `WhatsAppStatusScreen.tsx`, `LoginScreen.tsx`, `OnboardingScreen.tsx`.
Reference: `design/reference/{whatsapp-01-linked,whatsapp-02-scan,login-01-default,onboarding-01-studio,onboarding-02-connect}.jpg`.
Design source: `design/pose.dc.latest.html` (`isWhatsApp` L765, `isOnboarding` L860, `isLogin` L1041).

Verify: `cd app && npx tsc --noEmit` clean · `npm test` 60 suites / 337 tests green · eslint 1 pre-existing error (baseline was 4, now 1).

---

## WhatsApp (`whatsapp-01-linked`, `whatsapp-02-scan`)

Rebuilt the screen around the design's three states instead of the old single-hero + phone-input card.

- [x] LINKED hero: sage `✓` badge (76px ring, animated `Ring`), serif "Linked", number in mono, "Active just now".
- [x] Reply-only reassurance card (sage-dim, dot + copy) — kept, matched padding/radius/border.
- [x] "Re-link device" as an **outline** button (was "Re-link WhatsApp", solid+input).
- [x] "Simulate a disconnection" muted text link — **BUILT** (was missing). Local demo-only override that previews the disconnected view (prototype does the same local setState; no backend disconnect endpoint).
- [x] Removed the invented `helpLine` + phone-input `linkCard` from the linked state (design has neither).
- [x] DISCONNECTED / BANNED hero: broken-link badge (danger), serif title, muted number, "Last active …" (derived from `last_seen_at`), explainer, solid "Reconnect".
- [x] SCAN-TO-LINK: serif "Scan to link", breadcrumb "WhatsApp → Linked devices → Link a device" (arrows, was hyphens), white QR card, "LINK WITH A CODE INSTEAD" card with mono code + amber "Expires in Ns" **live** countdown, "Save" (sage text → `goBack`).
- [x] QR and pairing code now render **together** when both are present (matches the reference); previously the code hid the QR.
- [x] Live countdown preserved and hardened: anchored to server `pairing_code_created_at`, keyed on the code so a new code re-anchors; expiry shows "getting a new one" and does NOT relaunch the worker (the "Couldn't link device" fix stays intact).
- [x] Lint: reworked the countdown to lazy `useState` init (dropped the `useRef().current`-in-render + synchronous set-state-in-effect) — 4 baseline errors down to 1.

Backend wiring unchanged: `fetchWaSessionStatus` poll (3s while connecting), `requestWaSessionLink`, remembered-number prefill.

Deviations:
- **Not-linked (null) fallback** has no design reference (onboarding does the first link). Kept a minimal number-input card there only, since the pairing-code flow needs a number and there is nowhere else to enter it. Design-covered states carry no input.
- "Active just now" is shown as the design's static string for a linked session (a linked session is active); `last_seen_at` is still used for the disconnected "Last active …" line.
- "Simulate a disconnection" is a local demo affordance (from the prototype), not a real disconnect.

## Login (`login-01-default`)

- [x] Verified MATCH — no code change. posé wordmark (animated sage dot), serif hero "Your inbox, quietly handled", subtitle, white "Continue with Google" (multicolour G), outline "Continue with email", terms line. Padding 34/26/26, button radius 14, Google text `#1f1b16` all match the source. Real Cognito PKCE auth wiring untouched.

## Onboarding (`onboarding-01-studio`, `onboarding-02-connect`)

Was a single step that created the tenant and dropped into the app. Now a 2-step wizard.

- [x] Header: brand row + **animated progress dots** (active dot 22px, other 8px; dot-2 dims until reached) + **close X** — X was missing.
- [x] Step 1 "Let’s set up your studio": kicker, serif title, BUSINESS NAME field, "LANGUAGES YOUR AI SPEAKS" chips (Français DEFAULT, English, Español, Português, Italiano, Deutsch, العربية, Русский), help line, Continue. Persists to real `tenants` via `createTenant` (business_name, languages, default_language, device timezone).
- [x] Step 2 "Connect WhatsApp": **BUILT** — serif title + sub, launches the real per-tenant worker (`requestWaSessionLink`) and polls the session, showing the QR and/or pairing code (mono) with an amber live "Expires in Ns" countdown, then "Enter posé".
- [x] Handoff: the tenant query is invalidated only on "Enter posé" (or close-from-step-2), so `RootNavigator` keeps the wizard mounted through step 2 instead of swapping away the instant the tenant is created.
- [x] Close X: signs out before a tenant exists (the only real exit), enters the app once it does.

Deviations:
- Design has no phone-number field in onboarding; step 2 launches the QR/code flow with no number (matches the prototype). If the worker only returns a pairing code for a numbered flow, the code still renders when present.
- `onbSkip` in the prototype jumps to the inbox with no tenant; that is impossible in the real gate, so close X signs out instead (documented above).

## States I could NOT fully verify (need emulator at consolidation)
- Exact pixel spacing of the scan-to-link QR + code card stack vs the reference (built to the source CSS values; not screenshotted).
- Live countdown visuals over time and the expired "getting a new one" swap (asserted in tests, not on-device).
- Real QR/pairing-code content in onboarding step 2 (needs a live worker; polling + render path is wired and unit-tested with mocks).
