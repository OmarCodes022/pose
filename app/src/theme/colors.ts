// Exact posé design tokens, ported 1:1 from the prototype's :root CSS
// variables. These are the single source of truth for colour across the
// app - screens reference `colors.x`, never a raw hex. Names mirror the
// design's own variable names so the port stays traceable to source.
export const colors = {
  bg: '#141310',
  s0: '#1B1915',
  s1: '#232019',
  s2: '#2C2820',
  s3: 'rgba(55,50,39,0.06)', // --s3: #37322710 (6% alpha)
  field: '#100F0C',

  line: 'rgba(240,232,214,0.08)',
  line2: 'rgba(240,232,214,0.15)',

  tx: '#F2ECDF',
  t2: '#B2AA97',
  t3: '#847C6A',

  sage: '#A8C6A0',
  sageDim: 'rgba(168,198,160,0.14)',
  amber: '#E2C08A',
  amberDim: 'rgba(226,192,138,0.15)',
  clay: '#DDA588',
  clayDim: 'rgba(221,165,136,0.15)',
  blue: '#9DB4D0',
  blueDim: 'rgba(157,180,208,0.14)',
  danger: '#E58F82',

  // Incidental values used inline in the prototype.
  linkHover: '#c6dcbf',
  selection: 'rgba(168,198,160,0.28)',
  white: '#FFFFFF',
} as const;

export type ColorToken = keyof typeof colors;
