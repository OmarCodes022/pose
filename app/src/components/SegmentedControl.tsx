import { Text, View } from 'react-native';
import { PressableScale } from './anim';
import { colors, fonts, radius } from '../theme';

// The posé segmented picker, in the two shapes the prototype uses:
//  - 'chip'  : standalone buttons with a 7px gap; the active one is
//              sage-dim filled with a sage border + sage text. Used for the
//              AI tone / message-length pickers (isBehavior).
//  - 'track' : buttons sharing one field-coloured track; the active one is
//              a cream (--tx) fill with near-black text. Used for the
//              timeout-behaviour picker on the booking-rules screen (isRules).
// Each option exposes accessibilityState.selected so tests (and assistive
// tech) can read which segment is active.
const ACTIVE_CHIP_BORDER = 'rgba(168,198,160,0.45)';

export type SegmentedOption<T extends string> = { value: T; label: string };

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  variant = 'chip',
  testIDPrefix,
}: {
  options: readonly SegmentedOption<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
  variant?: 'chip' | 'track';
  testIDPrefix?: string;
}) {
  if (variant === 'track') {
    return (
      <View style={{ flexDirection: 'row', backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.chip, padding: 3, gap: 2 }}>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <PressableScale
              key={opt.value}
              testID={testIDPrefix ? `${testIDPrefix}-${opt.value}` : undefined}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onChange(opt.value)}
              style={{ flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center', backgroundColor: active ? colors.tx : 'transparent' }}
            >
              <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: active ? colors.bg : colors.t2 }}>{opt.label}</Text>
            </PressableScale>
          );
        })}
      </View>
    );
  }

  return (
    <View style={{ flexDirection: 'row', gap: 7 }}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <PressableScale
            key={opt.value}
            testID={testIDPrefix ? `${testIDPrefix}-${opt.value}` : undefined}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(opt.value)}
            style={{ flex: 1, paddingVertical: 9, paddingHorizontal: 4, borderRadius: radius.md, alignItems: 'center', backgroundColor: active ? colors.sageDim : colors.field, borderWidth: 1, borderColor: active ? ACTIVE_CHIP_BORDER : colors.line2 }}
          >
            <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color: active ? colors.sage : colors.t2 }}>{opt.label}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}
