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
