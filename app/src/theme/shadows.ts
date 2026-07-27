// The four shadow values from the design, as RN `boxShadow` strings
// (CSS syntax, supported on the new architecture; Android blurs need
// API 28+). The approval card's negative spread is inexpressible with
// the legacy shadow*/elevation props, hence boxShadow.
export const shadows = {
  approval: '0 20px 44px -26px rgba(0,0,0,0.85)', // approval card
  sheet: '0 6px 18px rgba(0,0,0,0.45)', // bottom sheets + FAB
  chip: '0 2px 7px rgba(0,0,0,0.45)', // reaction chip
  knob: '0 1px 3px rgba(0,0,0,0.4)', // toggle knob
} as const;
