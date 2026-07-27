// Design copy for the onboarding wizard, verbatim from the prototype's
// L_EN (English only for now; i18n is wired later). Em dashes in the
// source are rendered as hyphens per house style.
export const L = {
  brand: 'posé',
  step: 'Step {n} of 8',
  continue: 'Continue',
  skip_step: 'Skip for now',
  back: 'Back',
  looks_good: 'Looks good',
  customize: 'Customize',

  // Step 1 - basics
  kicker: 'Welcome to posé',
  title: 'Let’s set up your studio',
  sub: 'A few basics and your AI receptionist is ready. Everything here is editable later.',
  biz_name: 'Business name',
  langs_q: 'Languages your AI speaks',
  langs_help: 'Pick every language you work in - the AI only ever writes in these. You can change this anytime in Settings.',
  default_tag: 'Default',

  // Step 2 - services
  svc_kicker: 'Services',
  svc_title: 'What do you offer?',
  svc_why: 'Your AI can only propose what is listed here, and it quotes these exact prices - so it never invents one. Customize to add or edit a service.',
  svc_ok: '{n} active - your AI can take bookings.',
  svc_none: 'No services yet - your AI stays off.',
  svc_inactive: 'Inactive',

  // Step 3 - availability
  av_kicker: 'Availability',
  av_title: 'When do you work?',
  av_why: 'Your AI only offers slots inside these hours. Anything outside is declined automatically, so you are never booked on a day off.',
  closed: 'Closed',

  // Step 4 - address & access
  addr_kicker: 'Address & access',
  addr_title: 'Where do clients come?',
  addr_why: 'Your address and door code. How the AI handles them is a safety choice - pick deliberately.',
  addr_studio: 'Studio address',
  addr_access: 'Access notes',
  addr_mode: 'Who can get your address',
  addr_priv: 'Private · after confirmation',
  addr_priv_d: 'Hidden until a client confirms (~30 min before). No-shows never receive it. Recommended if you work from home.',
  addr_pub: 'Public · AI shares on request',
  addr_pub_d: 'The AI gives it to anyone who asks. Best for a shop or studio with a public storefront.',

  // Step 5 - booking rules
  rules_kicker: 'Booking rules',
  rules_title: 'How your calendar is protected',
  rules_why: 'These guardrails stop back-to-back bookings and unconfirmed no-shows. The defaults suit most solo providers.',
  rule_buffer: 'Buffer between visits',
  rule_buffer_h: 'Time to reset the room and breathe before the next client.',
  rule_reconfirm: 'Reconfirm before slot',
  rule_reconfirm_h: 'The AI asks the client to reconfirm. No answer and the slot is released.',
  rule_none: 'None',
  unit_min: 'min',

  // Step 6 - conversation flow
  flow_kicker: 'Conversation flow',
  flow_title: 'The script your AI follows',
  flow_why: 'Every new enquiry runs through these steps in order. Turn off any you do not need and the AI skips it.',

  // Step 7 - AI & languages
  ai_kicker: 'AI & languages',
  ai_title: 'How your AI sounds',
  ai_why: 'Tone and length shape every reply. Your AI only writes in the languages you picked at the start.',
  ai_langs: 'Languages',
  tone: 'Tone',
  msg_length: 'Message length',
  tone_warm: 'Warm',
  tone_neutral: 'Neutral',
  tone_direct: 'Direct',
  len_short: 'Short',
  len_medium: 'Medium',
  len_detailed: 'Detailed',

  // Step 8 - connect WhatsApp
  connect_title: 'Connect WhatsApp',
  connect_sub: 'Link your business number so posé can read and reply.',
  finish: 'Enter posé',
  skip_wa: 'Connect later',
  wa_expires: 'Expires in {n}s',
} as const;

// The prototype's friendly labels for the canonical flow-step keys
// (fs_* in L_EN). Unknown custom keys fall back to the raw key.
export const FLOW_LABELS: Record<string, string> = {
  greeting: 'Greeting',
  propose_services: 'Propose services',
  lock_service: 'Lock service',
  schedule: 'Schedule',
  collect_details: 'Collect details',
  confirmation_notice: 'Confirmation notice',
};

// Weekday labels (L_EN wd_mon..wd_sun), indexed by the API's weekday
// numbering (0 = Monday .. 6 = Sunday).
export const WEEKDAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
