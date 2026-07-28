import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { HandsetGlyph } from '../Glyphs';
import { colors, fonts } from '../../theme';
import { formatMessageTime } from './meta';

export type CallDirection = 'missed' | 'incoming' | 'outgoing';

// Direction -> tint + copy (design: callAccent/callDim/callTitle).
const CALL: Record<CallDirection, { accent: string; dim: string; titleKey: string }> = {
  missed: { accent: colors.danger, dim: 'rgba(229,143,130,0.14)', titleKey: 'call_missed' },
  incoming: { accent: colors.sage, dim: colors.sageDim, titleKey: 'call_incoming' },
  outgoing: { accent: colors.blue, dim: colors.blueDim, titleKey: 'call_outgoing' },
};

// Our system rows carry the direction in `content` ('missed_call' today;
// incoming/outgoing reserved for when the worker reports them).
export function callDirectionFor(content: string | null): CallDirection | null {
  if (content === 'missed_call') return 'missed';
  if (content === 'incoming_call') return 'incoming';
  if (content === 'outgoing_call') return 'outgoing';
  return null;
}

// A centred call-log card (design: m.isCall): --s2, radius 13, a 30px
// direction-tinted handset circle, 13px/700 title and 11.5 t3 time.
export function CallLogCard({ direction, sentAt }: { direction: CallDirection; sentAt: string }) {
  const { t } = useTranslation();
  const c = CALL[direction];
  return (
    <View
      style={{
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: colors.s2,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 13,
        paddingVertical: 9,
        paddingHorizontal: 13,
      }}
    >
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.dim, alignItems: 'center', justifyContent: 'center' }}>
        <HandsetGlyph color={c.accent} />
      </View>
      <View style={{ minWidth: 0 }}>
        <Text style={{ fontSize: 13, fontFamily: fonts.bodyBold, color: c.accent }}>{t(c.titleKey)}</Text>
        <Text style={{ fontSize: 11.5, color: colors.t3, marginTop: 1, fontFamily: fonts.body }}>{formatMessageTime(sentAt)}</Text>
      </View>
    </View>
  );
}
