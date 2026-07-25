# DESIGN_TODO — WhatsApp status, Onboarding, Login

Reconciling `WhatsAppStatusScreen`, `OnboardingScreen`, `LoginScreen`
against the latest posé design (`posé - AI Receptionist.html`,
`screen==='whatsapp' | 'onboarding' | 'login'`).

## Onboarding (`OnboardingScreen.tsx`)
- [x] Replace the comma-separated "Languages you speak" text input +
      "Default language" text field + "Timezone" text field with the
      design's **language chip picker** (`onbLangChips`): wrap of
      toggleable chips, selected = sage-dim / sage / sage border,
      unselected = s1 / t2 / line2, the first selected chip carries a
      "Default" tag.
- [x] Field label spec: 11px / 700 / .05em uppercase / t3, margin-bottom
      7 (name) / 9 (languages).
- [x] Inputs: radius 12, padding 13x14, font 14.5 (was radius 14).
- [x] Field group gap 20 (was 14).
- [x] Languages help line (`onb_langs_help`) under the chips: 12 / t3 /
      line-height 1.45.
- [x] Continue button now **full-width** (padding 15, radius 14, sage,
      font 15 / 700) at the bottom, not the half-width footer button.
- [x] Kicker / title / sub already matched — left as-is.
- Gap (deferred, noted): design step0 has a top-right ✕ skip and a
      2nd WhatsApp-connect step. The real app's onboarding is the tenant
      gate (RootNavigator swaps to the app on success, WA linking lives
      in Settings), so there is nowhere to skip to and no step 2 here —
      brand + progress dots kept, ✕ omitted.
- Gap (deferred, noted): design step0 collects no timezone. Backend
      `createTenant` requires one, so timezone is derived from the device
      (`Intl…resolvedOptions().timeZone`, fallback Europe/Paris) instead
      of a visible field. `default_language` = first selected chip.

## Login (`LoginScreen.tsx`)
- [x] Verified against `screen==='login'`: container padding, brand dot
      + glow, serif welcome 33 / sub 14.5, white Google button (padded
      15, radius 14, gap 11) + outline email button + terms line all
      already match. No visual changes required.
- [x] Added a render test (copy + both actions present).

## WhatsApp status (`WhatsAppStatusScreen.tsx`) — restyle only, logic frozen
- [x] Header back chevron 27px (was 30), title spec unchanged.
- [x] Linked check mark 32px (was 34) to match design.
- [x] Pairing code: mono 30px / letter-spacing 4.2 (was 32 / 4) to match
      `screen==='whatsapp'` code card.
- [x] Reply-only card padding 14x15 (was 15) — matches design.
- [x] Buttons: radius 13 to match the design's WA button radius.
- Preserved: all exported constants/functions
      (`PAIRING_CODE_TTL_SECONDS`, `CONNECTING_TIMEOUT_SECONDS`,
      `friendlyLinkError`, `ConnectingView`), server-time countdown,
      no-auto-relaunch, "Use a different number", back nav, and every
      existing test's copy. The design's "Simulate a disconnection"
      demo control and its input-less linked view are demo-only; the
      real re-link input stays (functional requirement).
</content>
