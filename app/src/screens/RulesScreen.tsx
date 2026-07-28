import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchTenantSettings, updateTenantSettings, type TenantSettingsUpdate } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { Entrance } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import { SegmentedControl } from '../components/SegmentedControl';
import '../i18n';
import { colors, fonts, radius } from '../theme';

// Booking rules (isRules), matched to the reference: a single rounded card
// of rows — confirmation window, approval timeout, an "If you don't answer
// in time" Hold/Auto-approve segmented (cream active fill, per the design),
// overbooking ratio and quiet hours. Values stay editable (per the state
// inventory: the app keeps editable inputs) but render as plain right-
// aligned text to match the design. All five fields are real tenant
// columns, wired to PATCH /tenant. Copy comes from the i18n resources
// (design booking_rules / conf_window / ... keys).

export function RulesScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  async function save(update: TenantSettingsUpdate) {
    await updateTenantSettings(client, update);
    void queryClient.invalidateQueries({ queryKey: ['tenant'] });
  }

  // The design writes "45 min" (spaced) but "2×" (unspaced); the space is
  // part of the unit string passed down.
  const minUnit = ` ${t('mins')}`;

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <Entrance>
        <ScreenHeader title={t('booking_rules')} />
      </Entrance>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} showsVerticalScrollIndicator={false}>
        <Entrance>
          <View style={{ marginHorizontal: 18, marginTop: 16, marginBottom: 8, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
            <NumberRow label={t('conf_window')} unit={minUnit} value={data?.confirmation_window_min} onSave={(n) => save({ confirmation_window_min: n })} />
            <NumberRow label={t('appr_timeout')} unit={minUnit} value={data?.approval_timeout_min} onSave={(n) => save({ approval_timeout_min: n })} />
            <BehaviorRow value={data?.approval_timeout_behavior} onSave={(b) => save({ approval_timeout_behavior: b })} />
            <NumberRow label={t('overbook')} unit="×" value={data?.overbook_ratio} onSave={(n) => save({ overbook_ratio: n })} />
            <QuietHoursRow start={data?.quiet_hours?.start ?? ''} end={data?.quiet_hours?.end ?? ''} onSave={(start, end) => save({ quiet_hours: start && end ? { start, end } : null })} last />
          </View>
        </Entrance>
      </ScrollView>
    </View>
  );
}

function RowShell({ children, last }: { children: React.ReactNode; last?: boolean }) {
  return <View style={{ paddingVertical: 13, paddingHorizontal: 15, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.line }}>{children}</View>;
}

const labelStyle = { fontSize: 14, fontFamily: fonts.bodyMedium, color: colors.tx } as const;
const valueStyle = { fontSize: 13.5, fontFamily: fonts.body, color: colors.t2 } as const;
// Editable values get the design's input chrome (field fill, line2 border,
// radius 12) so they visibly read as editable - bare text hid the
// affordance entirely (owner-reported).
const editBox = {
  ...valueStyle,
  color: colors.tx,
  backgroundColor: colors.field,
  borderWidth: 1,
  borderColor: colors.line2,
  borderRadius: radius.input,
  paddingVertical: 5,
  paddingHorizontal: 9,
  textAlign: 'right',
} as const;

// A single-line "label … value unit" row. The value is a boxed,
// right-aligned input (see editBox). `unit` is appended verbatim - the
// design writes "45 min" (spaced) but "2×" (unspaced), so callers pass
// the space when the design shows one.
function NumberRow({ label, unit, value, onSave, last }: { label: string; unit: string; value: number | undefined; onSave: (n: number) => void; last?: boolean }) {
  // Seed from the current value so a value already present on first render
  // (react-query cache) shows immediately - otherwise it stayed blank because
  // the sync below only fires when value CHANGES from its initial.
  const [text, setText] = useState(value !== undefined ? String(value) : '');
  // Sync the loaded server value into local edit state without an effect
  // (the React "adjust state during render on prop change" pattern).
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setText(value !== undefined ? String(value) : '');
  }
  return (
    <RowShell last={last}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Text style={[labelStyle, { flex: 1 }]}>{label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TextInput
            style={[editBox, { minWidth: 46 }]}
            keyboardType="number-pad"
            value={text}
            onChangeText={setText}
            onEndEditing={() => {
              const n = parseInt(text, 10);
              if (!Number.isNaN(n) && n !== value) onSave(n);
            }}
          />
          <Text style={[valueStyle, { marginLeft: 5 }]}>{unit}</Text>
        </View>
      </View>
    </RowShell>
  );
}

// The design's timeout-behaviour picker: the shared track-variant
// segmented control (field-coloured track, cream active fill).
function BehaviorRow({ value, onSave }: { value: 'hold' | 'auto_approve' | undefined; onSave: (b: 'hold' | 'auto_approve') => void }) {
  const { t } = useTranslation();
  const options = [
    { value: 'hold', label: t('beh_hold') },
    { value: 'auto_approve', label: t('beh_auto') },
  ] as const;
  return (
    <RowShell>
      <Text style={[labelStyle, { marginBottom: 9 }]}>{t('timeout_beh')}</Text>
      <SegmentedControl testIDPrefix="timeout-behavior" variant="track" options={options} value={value} onChange={onSave} />
    </RowShell>
  );
}

// Quiet hours: label left, "start – end" borderless inputs on the right of
// the same row (matching the design's single-line "22:00 – 08:00").
function QuietHoursRow({ start, end, onSave, last }: { start: string; end: string; onSave: (start: string, end: string) => void; last?: boolean }) {
  const { t } = useTranslation();
  const [s, setS] = useState(start);
  const [e, setE] = useState(end);
  // Re-sync when the loaded server value changes (render-phase adjustment).
  const [snap, setSnap] = useState({ start, end });
  if (snap.start !== start || snap.end !== end) {
    setSnap({ start, end });
    setS(start);
    setE(end);
  }
  const commit = () => {
    if (s.trim() !== start || e.trim() !== end) onSave(s.trim(), e.trim());
  };
  const box = { ...editBox, minWidth: 58 };
  return (
    <RowShell last={last}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Text style={[labelStyle, { flex: 1 }]}>{t('quiet_hours')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TextInput style={box} placeholder="22:00" placeholderTextColor={colors.t3} value={s} onChangeText={setS} onEndEditing={commit} />
          <Text style={valueStyle}> – </Text>
          <TextInput style={box} placeholder="08:00" placeholderTextColor={colors.t3} value={e} onChangeText={setE} onEndEditing={commit} />
        </View>
      </View>
    </RowShell>
  );
}
