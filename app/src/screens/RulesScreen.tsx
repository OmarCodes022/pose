import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettingsUpdate } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { FadeSlideIn } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import { SegmentedControl } from '../components/SegmentedControl';
import { colors, fonts, radius } from '../theme';

// Booking rules (isRules): the confirmation window, approval timeout +
// behaviour, overbooking ratio and quiet hours. These tenant fields lost
// their editing surface when the AI-&-languages screen was scoped to
// personality only, so this screen restores it, wired to PATCH /tenant.
const L = {
  title: 'Booking rules',
  conf_window: 'Confirmation window',
  appr_timeout: 'Approval timeout',
  timeout_beh: 'If you don’t answer in time',
  beh_hold: 'Hold',
  beh_auto: 'Auto-approve',
  overbook: 'Overbooking (tentatives/slot)',
  quiet_hours: 'Quiet hours',
} as const;

export function RulesScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  async function save(update: TenantSettingsUpdate) {
    await updateTenantSettings(client, update);
    void queryClient.invalidateQueries({ queryKey: ['tenant'] });
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={L.title} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <FadeSlideIn delay={0} style={{ marginHorizontal: 18, marginTop: 16, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
          <NumberRow label={L.conf_window} unit="min" value={data?.confirmation_window_min} onSave={(n) => save({ confirmation_window_min: n })} />
          <NumberRow label={L.appr_timeout} unit="min" value={data?.approval_timeout_min} onSave={(n) => save({ approval_timeout_min: n })} />
          <BehaviorRow value={data?.approval_timeout_behavior} onSave={(b) => save({ approval_timeout_behavior: b })} />
          <NumberRow label={L.overbook} unit="×" value={data?.overbook_ratio} onSave={(n) => save({ overbook_ratio: n })} />
          <QuietHoursRow start={data?.quiet_hours?.start ?? ''} end={data?.quiet_hours?.end ?? ''} onSave={(start, end) => save({ quiet_hours: start && end ? { start, end } : null })} last />
        </FadeSlideIn>
      </ScrollView>
    </View>
  );
}

function RowShell({ children, last }: { children: React.ReactNode; last?: boolean }) {
  return <View style={{ paddingVertical: 13, paddingHorizontal: 15, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.line }}>{children}</View>;
}

function NumberRow({ label, unit, value, onSave, last }: { label: string; unit: string; value: number | undefined; onSave: (n: number) => void; last?: boolean }) {
  const [text, setText] = useState('');
  useEffect(() => { if (value !== undefined) setText(String(value)); }, [value]);
  return (
    <RowShell last={last}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Text style={{ flex: 1, fontSize: 14, fontFamily: fonts.bodyMedium, color: colors.tx }}>{label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TextInput
            style={{ minWidth: 46, textAlign: 'right', backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 6, fontSize: 13.5, color: colors.tx, fontFamily: fonts.body }}
            keyboardType="number-pad"
            value={text}
            onChangeText={setText}
            onEndEditing={() => {
              const n = parseInt(text, 10);
              if (!Number.isNaN(n) && n !== value) onSave(n);
            }}
          />
          <Text style={{ fontSize: 13.5, color: colors.t3, fontFamily: fonts.body }}>{unit}</Text>
        </View>
      </View>
    </RowShell>
  );
}

const BEHAVIOR_OPTS = [
  { value: 'hold', label: L.beh_hold },
  { value: 'auto_approve', label: L.beh_auto },
] as const;

function BehaviorRow({ value, onSave }: { value: 'hold' | 'auto_approve' | undefined; onSave: (b: 'hold' | 'auto_approve') => void }) {
  return (
    <RowShell>
      <Text style={{ fontSize: 14, fontFamily: fonts.bodyMedium, color: colors.tx, marginBottom: 9 }}>{L.timeout_beh}</Text>
      <SegmentedControl variant="track" testIDPrefix="timeout-behavior" options={BEHAVIOR_OPTS} value={value} onChange={onSave} />
    </RowShell>
  );
}

function QuietHoursRow({ start, end, onSave, last }: { start: string; end: string; onSave: (start: string, end: string) => void; last?: boolean }) {
  const [s, setS] = useState('');
  const [e, setE] = useState('');
  useEffect(() => { setS(start); setE(end); }, [start, end]);
  const commit = () => { if (s !== start || e !== end) onSave(s.trim(), e.trim()); };
  const box = { flex: 1, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 6, fontSize: 13.5, color: colors.tx, fontFamily: fonts.body, textAlign: 'center' as const };
  return (
    <RowShell last={last}>
      <Text style={{ fontSize: 14, fontFamily: fonts.bodyMedium, color: colors.tx, marginBottom: 9 }}>{L.quiet_hours}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput style={box} placeholder="22:00" placeholderTextColor={colors.t3} value={s} onChangeText={setS} onEndEditing={commit} />
        <Text style={{ color: colors.t3 }}>–</Text>
        <TextInput style={box} placeholder="08:00" placeholderTextColor={colors.t3} value={e} onChangeText={setE} onEndEditing={commit} />
      </View>
    </RowShell>
  );
}
