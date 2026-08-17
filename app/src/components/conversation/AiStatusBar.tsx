import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import type { ApiClient } from '../../api/client';
import type { ConversationDetail } from '../../api/conversationDetail';
import { resumeConversation, takeoverConversation } from '../../api/takeover';
import { PressableScale, PulseDot } from '../anim';
import { CalendarGlyph } from '../Glyphs';
import '../../i18n';
import { colors, fonts } from '../../theme';

// The conversation status strip (design: statusLabel/Accent/Dim): four
// states, colour-coded, with Take over only in auto and Resume AI only in
// manual. `blocked` (setup incomplete: no services or no address) trumps
// the per-conversation status and offers no button, matching the design's
// blocked-AI gate. The global kill switch shows its own plain state.
const AI_STATUS: Record<ConversationDetail['ai_status'] | 'blocked', { labelKey: string; accent: string; dim: string }> = {
  auto: { labelKey: 'ai_replying', accent: colors.sage, dim: colors.sageDim },
  paused: { labelKey: 'ai_await', accent: colors.amber, dim: colors.amberDim },
  manual: { labelKey: 'you_manual', accent: colors.blue, dim: colors.blueDim },
  blocked: { labelKey: 'ai_blocked_conv', accent: colors.danger, dim: 'rgba(229,143,130,0.14)' },
};

export function AiStatusBar({
  conversationId,
  aiStatus,
  globallyPaused,
  blocked,
  client,
  onChanged,
  onBookSession,
}: {
  conversationId: string;
  aiStatus: ConversationDetail['ai_status'];
  globallyPaused: boolean;
  blocked: boolean;
  client: ApiClient;
  onChanged: () => void;
  onBookSession?: () => void;
}) {
  const { t } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Precedence: setup-blocked > kill switch > per-conversation status. The
  // kill-switch copy (app_kill_switch_on) is a deliberate honesty deviation
  // from the prototype (which would keep claiming "AI is replying" while
  // the switch is off).
  const { labelKey, accent, dim } = blocked
    ? AI_STATUS.blocked
    : globallyPaused
      ? { labelKey: 'app_kill_switch_on', accent: colors.amber, dim: colors.amberDim }
      : AI_STATUS[aiStatus];
  const showTakeOver = !blocked && !globallyPaused && aiStatus === 'auto';
  const showResume = !blocked && !globallyPaused && aiStatus === 'manual';

  async function run(action: () => Promise<unknown>) {
    setIsSubmitting(true);
    try {
      await action();
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
        paddingHorizontal: 16,
        paddingVertical: 9,
        backgroundColor: dim,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      <PulseDot size={7} color={accent} duration={2000} />
      <Text style={{ flex: 1, fontSize: 12.5, color: accent, fontFamily: fonts.bodySemibold }}>{t(labelKey)}</Text>
      {showTakeOver && (
        <StatusButton label={t('take_over')} variant="outline" onPress={() => void run(() => takeoverConversation(client, conversationId))} disabled={isSubmitting} />
      )}
      {showResume && onBookSession && (
        <PressableScale
          testID="qb-short"
          onPress={onBookSession}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 11, borderRadius: 9, backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line2 }}
        >
          <CalendarGlyph color={colors.t2} size={13} />
          <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, color: colors.tx }}>{t('qb_short')}</Text>
        </PressableScale>
      )}
      {showResume && (
        <StatusButton label={t('resume_ai')} variant="filled" onPress={() => void run(() => resumeConversation(client, conversationId))} disabled={isSubmitting} />
      )}
    </View>
  );
}

function StatusButton({ label, variant, onPress, disabled }: { label: string; variant: 'outline' | 'filled'; onPress: () => void; disabled?: boolean }) {
  const filled = variant === 'filled';
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      style={{
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: 9,
        backgroundColor: filled ? colors.sage : colors.s2,
        borderWidth: filled ? 0 : 1,
        borderColor: colors.line2,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, color: filled ? colors.bg : colors.tx }}>{label}</Text>
    </PressableScale>
  );
}
