import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { BRAND } from '../LoginScreen';

// Design copy for the onboarding wizard, resolved from the i18n bundles:
// the prototype's keys (onb_*, rule_*, tone/len pickers, ...) plus the
// app_onb_* keys for app-only strings (errors, loaders) the design has no
// counterpart for. Em dashes in the design source are rendered as hyphens
// per house style (the bundles carry that conversion for these keys).
//
// The hook returns the same flat shape the old `const L` export had, so
// the step components' `L.x` call sites are unchanged - each component
// just swapped the module import for `const L = useOnboardingCopy()`.
// The templated entries (step, svc_ok, wa_expires) stay raw "{n}"
// templates: i18next leaves placeholders whose variable is not passed
// untouched (interpolation.skipOnVariables), so the existing
// `.replace('{n}', ...)` call sites keep working in every locale.
export function useOnboardingCopy() {
  const { t } = useTranslation();
  return useMemo(
    () =>
      ({
        brand: BRAND,
        step: t('onb_step'),
        continue: t('onb_continue'),
        skip_step: t('onb_skip_step'),
        back: t('onb_back'),
        looks_good: t('onb_looks_good'),
        customize: t('onb_customize'),

        // Step 1 - basics
        kicker: t('onb_kicker'),
        title: t('onb_title'),
        sub: t('onb_sub'),
        biz_name: t('biz_name'),
        langs_q: t('onb_langs_q'),
        langs_help: t('onb_langs_help'),
        default_tag: t('onb_default_tag'),
        name_required: t('app_onb_name_required'),
        create_error: t('app_onb_create_error'),
        default_biz_name: t('app_onb_default_biz_name'),
        skip_setup: t('app_onb_skip_setup'),

        // Step 2 - services
        svc_kicker: t('onb_svc_kicker'),
        svc_title: t('onb_svc_title'),
        svc_why: t('onb_svc_why'),
        svc_ok: t('onb_svc_ok'),
        svc_none: t('onb_svc_none'),
        svc_inactive: t('svc_inactive'),
        load_services_error: t('app_onb_load_services_error'),
        untitled_service: t('app_onb_untitled_service'),

        // Step 3 - availability
        av_kicker: t('onb_av_kicker'),
        av_title: t('onb_av_title'),
        av_why: t('onb_av_why'),
        closed: t('closed'),
        load_hours_error: t('app_onb_load_hours_error'),

        // Step 4 - address & access
        addr_kicker: t('onb_addr_kicker'),
        addr_title: t('onb_addr_title'),
        addr_why: t('onb_addr_why'),
        addr_street: t('addr_street'),
        addr_city: t('addr_city'),
        addr_zip: t('addr_zip'),
        addr_zone: t('addr_zone'),
        addr_access: t('addr_access'),
        addr_mode: t('onb_addr_mode'),
        addr_priv: t('onb_addr_priv'),
        addr_priv_d: t('onb_addr_priv_d'),
        addr_pub: t('onb_addr_pub'),
        addr_pub_d: t('onb_addr_pub_d'),
        save_address_error: t('app_onb_save_address_error'),

        // Step 5 - booking rules
        rules_kicker: t('onb_rules_kicker'),
        rules_title: t('onb_rules_title'),
        rules_why: t('onb_rules_why'),
        rule_buffer: t('rule_buffer'),
        rule_buffer_h: t('rule_buffer_h'),
        rule_reconfirm: t('rule_reconfirm'),
        rule_reconfirm_h: t('rule_reconfirm_h'),
        rule_none: t('rule_none'),
        unit_min: t('unit_min'),
        save_rule_error: t('app_onb_save_rule_error'),

        // Step 6 - conversation flow
        flow_kicker: t('onb_flow_kicker'),
        flow_title: t('onb_flow_title'),
        flow_why: t('onb_flow_why'),
        load_flow_error: t('app_onb_load_flow_error'),
        flow_update_error: t('app_onb_flow_update_error'),

        // Step 7 - AI & languages
        ai_kicker: t('onb_ai_kicker'),
        ai_title: t('onb_ai_title'),
        ai_why: t('onb_ai_why'),
        ai_langs: t('onb_ai_langs'),
        tone: t('tone'),
        msg_length: t('msg_length'),
        tone_warm: t('tone_warm'),
        tone_neutral: t('tone_neutral'),
        tone_direct: t('tone_direct'),
        len_short: t('len_short'),
        len_medium: t('len_medium'),
        len_detailed: t('len_detailed'),
        save_setting_error: t('app_onb_save_setting_error'),

        // Step 8 - connect WhatsApp
        connect_title: t('onb_connect_title'),
        connect_sub: t('onb_connect_sub'),
        finish: t('onb_finish'),
        skip_wa: t('onb_skip_wa'),
        wa_expires: t('wa_expires'),
        wa_launch_error: t('app_onb_wa_launch_error'),
        wa_preparing: t('app_onb_wa_preparing'),
      }) as const,
    [t],
  );
}

export type OnboardingCopy = ReturnType<typeof useOnboardingCopy>;

// The prototype's friendly labels for the canonical flow-step keys
// (fs_* in L_EN). Unknown custom keys fall back to the raw key.
export function useFlowLabels(): Record<string, string> {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      greeting: t('fs_greeting'),
      propose_services: t('fs_propose'),
      lock_service: t('fs_lock'),
      schedule: t('fs_schedule'),
      collect_details: t('fs_details'),
      confirmation_notice: t('fs_confirm'),
    }),
    [t],
  );
}

// Weekday labels (wd_mon..wd_sun), indexed by the API's weekday
// numbering (0 = Monday .. 6 = Sunday).
export function useWeekdayLabels(): readonly string[] {
  const { t } = useTranslation();
  return useMemo(
    () => [t('wd_mon'), t('wd_tue'), t('wd_wed'), t('wd_thu'), t('wd_fri'), t('wd_sat'), t('wd_sun')],
    [t],
  );
}
