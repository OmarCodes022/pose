// Barrel for the pose design system. Screens import from '../theme'.
export { colors } from './colors';
export type { ColorToken } from './colors';
export { fonts, text, em, label } from './typography';
export type { FontFamily } from './typography';
export { shadows } from './shadows';

// The design's radius scale, named by role (README, Radius section).
// The design's `50%` circles are `round` here.
export const radius = {
  sheet: 22, // bottom-sheet top corners
  bubble: 20, // message bubble (tail corner: `tail`)
  cardLg: 16, // large settings card
  card: 14, // standard card, primary button, banner
  cardSm: 13, // small card, list tile
  input: 12, // input, secondary button, small pill
  chip: 11, // chip, reaction bubble
  tag: 9, // tag, date separator
  tail: 7, // bubble tail corner (20/20/7/20 out, 20/20/20/7 in)
  pill: 999,
  round: 9999, // circles (use with equal w/h)
  // First-pass aliases; same values, kept so existing screens compile.
  sm: 7,
  md: 10, // utility radius used by small in-source controls
  lg: 11,
  xl: 14,
  xxl: 16,
} as const;

// Spacing is mostly literal px in the design (6/8/9/12/13/14/16/18/20/22/26);
// this scale covers the common steps for screens that want a token.
// `gutter` is the default 18px screen gutter (onboarding 20, auth 26).
export const space = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  gutter: 18,
  xl: 20,
  xxl: 26,
} as const;
