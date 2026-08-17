import { useTranslation } from 'react-i18next';
import { Pressable, Text } from 'react-native';
import '../i18n';
import { colors, fonts, radius } from '../theme';
import { Entrance } from './anim';

// The posé undo toast: a floating dark bar with the message and a sage
// Undo action (design: L.undo), entering with scrIn .2s. The prototype
// writes both the fill (#39342a) and this shadow inline - neither has a
// design token.
const TOAST_BG = '#39342a';
const TOAST_SHADOW = '0 16px 36px -18px rgba(0,0,0,0.9)';

export function Toast({
  msg,
  undoLabel,
  onUndo,
  bottom = 20,
  testID,
}: {
  msg: string;
  undoLabel?: string;
  /** Omit for an informational toast (no Undo action rendered). */
  onUndo?: () => void;
  /** Offset from the bottom of the screen the toast floats over. */
  bottom?: number;
  testID?: string;
}) {
  const { t } = useTranslation();
  return (
    <Entrance
      duration={200}
      testID={testID}
      style={{
        position: 'absolute',
        left: 14,
        right: 14,
        bottom,
        zIndex: 45,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 12,
        paddingHorizontal: 15,
        borderRadius: radius.card,
        backgroundColor: TOAST_BG,
        borderWidth: 1,
        borderColor: colors.line2,
        boxShadow: TOAST_SHADOW,
      }}
    >
      <Text style={{ flex: 1, fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{msg}</Text>
      {onUndo && (
        <Pressable
          onPress={onUndo}
          hitSlop={8}
          accessibilityRole="button"
          style={{ paddingVertical: 4, paddingHorizontal: 8 }}
        >
          <Text style={{ fontSize: 13, fontFamily: fonts.bodyBold, color: colors.sage }}>{undoLabel ?? t('undo')}</Text>
        </Pressable>
      )}
    </Entrance>
  );
}
