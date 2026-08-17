import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { describeError } from '../api/errors';
import { PressableScale } from './anim';
import { colors, fonts, radius } from '../theme';

// The shared failed-fetch state. describeError turns the caught error into a
// clear title (+ optional detail) and decides whether a retry makes sense:
// the offline case reads "No connection" with a "Try again" button, while a
// 4xx shows the server's own message and no retry. Centred and themed;
// `compact` tightens the vertical padding for use inside a card/sheet.
export function ErrorState({ error, onRetry, compact }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  const { t } = useTranslation();
  const { title, detail, retryable } = describeError(error, t);
  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <Text style={styles.title}>{title}</Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      {retryable && onRetry ? (
        <PressableScale testID="error-retry" onPress={onRetry} style={styles.retry}>
          <Text style={styles.retryText}>{t('app_retry')}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 8 },
  wrapCompact: { paddingVertical: 24 },
  title: { fontSize: 15, fontFamily: fonts.bodyBold, color: colors.tx, textAlign: 'center' },
  detail: { fontSize: 13, fontFamily: fonts.body, color: colors.t2, textAlign: 'center', lineHeight: 19.5, maxWidth: 300 },
  retry: { marginTop: 4, paddingVertical: 12, paddingHorizontal: 22, borderRadius: radius.cardSm, backgroundColor: colors.sage },
  retryText: { fontSize: 14, fontFamily: fonts.bodyBold, color: colors.bg },
});
