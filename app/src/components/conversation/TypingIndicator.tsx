import { Text, View } from 'react-native';
import { PulseDot } from '../anim';
import { colors, em, fonts } from '../../theme';

const AI_TYPING = 'writing a reply…';

// The "posé AI is writing" bubble (design: typingVisible): sage-tinted,
// right-aligned with the outgoing 20/20/7/20 tail, three 6px pulseGlow
// dots staggered 0/.2/.4s and the caption. Shown only while the AI holds
// the conversation AND the last message is the customer's.
export function TypingIndicator() {
  return (
    <View style={{ alignSelf: 'flex-end', alignItems: 'flex-end', gap: 3 }}>
      <Text
        style={{
          fontSize: 10,
          fontFamily: fonts.bodyBold,
          letterSpacing: em(10, 0.06),
          textTransform: 'uppercase',
          color: colors.sage,
        }}
      >
        posé AI
      </Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          backgroundColor: colors.sageDim,
          borderWidth: 1,
          borderColor: 'rgba(168,198,160,0.32)',
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          borderBottomRightRadius: 7,
          borderBottomLeftRadius: 20,
          paddingVertical: 11,
          paddingHorizontal: 14,
        }}
      >
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {[0, 200, 400].map((delay) => (
            <PulseDot key={delay} size={6} color={colors.sage} duration={1200} delay={delay} />
          ))}
        </View>
        <Text style={{ fontSize: 11.5, color: colors.sage, fontFamily: fonts.body }}>{AI_TYPING}</Text>
      </View>
    </View>
  );
}
