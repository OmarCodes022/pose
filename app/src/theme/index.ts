// Barrel for the posé design system. Screens import from '../theme'.
export { colors } from './colors';
export type { ColorToken } from './colors';
export { fonts } from './typography';
export type { FontFamily } from './typography';

// Corner radii seen across the prototype, named by the role they play.
export const radius = {
  sm: 7,
  md: 10,
  lg: 11,
  xl: 14,
  xxl: 16,
  pill: 999,
  round: 9999, // circles (use with equal w/h)
} as const;

// Spacing is mostly literal px in the design (6/8/9/12/13/14/16/18/20/22/26);
// this scale covers the common steps for screens that want a token.
export const space = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 26,
} as const;
