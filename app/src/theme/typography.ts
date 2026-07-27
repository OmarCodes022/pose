import type { TextStyle } from 'react-native';
import { colors } from './colors';

// The design's three type families, loaded via @expo-google-fonts in
// App.tsx. RN has no font-weight-maps-to-file magic, so each weight is
// its own family string and callers pick the exact one (never rely on
// fontWeight with custom fonts - it is ignored on Android).
//
//   Hanken Grotesk -> body/UI text (400/500/600/700)
//   Spectral       -> serif display: headings, names, avatars (400/500/600 + italic)
//   JetBrains Mono -> mono: codes, timers (500)
export const fonts = {
  body: 'HankenGrotesk_400Regular',
  bodyMedium: 'HankenGrotesk_500Medium',
  bodySemibold: 'HankenGrotesk_600SemiBold',
  bodyBold: 'HankenGrotesk_700Bold',

  serif: 'Spectral_400Regular',
  serifMedium: 'Spectral_500Medium',
  serifSemibold: 'Spectral_600SemiBold',
  serifItalic: 'Spectral_400Regular_Italic',

  mono: 'JetBrainsMono_500Medium',
} as const;

// The map handed to useFonts() in App.tsx. Keys are the family strings
// above; values are the imported font modules.
export type FontFamily = (typeof fonts)[keyof typeof fonts];

// Type scale in px, every stop verified against the prototype source.
// Where the README's summary table disagrees with the source, the source
// wins: root screen titles are 31px there, not the README's "25-27".
export const text = {
  // Spectral display, weight 500
  hero: 33, // Welcome title (login)
  screenTitle: 31, // Inbox / Calendar / Settings root titles
  heroSm: 30, // Sign-in title
  onbHero: 28, // Onboarding hero title
  subTitle: 27, // Connect-WhatsApp + sub-screen display titles
  stepTitle: 26, // Onboarding step titles
  contactName: 25,
  statusTitle: 24, // WhatsApp / SMS status headline
  stat: 22, // Stat-tile numerals
  wordmark: 21, // pose wordmark
  // Hanken Grotesk body/UI
  headerTitle: 17, // Sub-screen header title (700)
  button: 15, // Primary button, list row title (600/700)
  bubble: 14.5, // Message bubble text, settings row title (400)
  row: 14, // Row titles, field text (600)
  buttonSm: 13.5, // Secondary button, contact list subtitle (600)
  helper: 13, // Explanatory paragraphs (t3, line-height 1.55)
  chip: 12.5, // Chips, banner text, helper copy (600)
  pill: 12, // Pills, tab labels, dense meta (600/700)
  label: 11, // Uppercase section label (700)
  micro: 10.5, // Uppercase micro-tags, bubble author label (700)
} as const;

// CSS letter-spacing is em-based in the design; RN wants absolute px.
// em(11, 0.13) -> 1.43, matching the values screens already hardcode.
export const em = (size: number, track: number) => Math.round(size * track * 100) / 100;

// The recurring uppercase section label: 11px / 700 / .05em-.13em / t3.
// Spread it and override letterSpacing via em(11, ...) where the design
// widens the tracking (e.g. .16em on the inbox eyebrow).
export const label: TextStyle = {
  fontFamily: fonts.bodyBold,
  fontSize: text.label,
  letterSpacing: em(text.label, 0.05),
  textTransform: 'uppercase',
  color: colors.t3,
};
