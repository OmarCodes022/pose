import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import type { ConversationMessage } from '../../api/conversationDetail';
import { colors, fonts } from '../../theme';
import { formatSeconds, WAVE } from './meta';

// A voice-note bubble body (design: m.isAudio): a 34px play circle tinted
// by author (sage AI / clay you / t2 customer), the 22-bar waveform at .5
// opacity, and the duration. Playback is real (expo-audio); the duration
// shows once the file's metadata has loaded.

const ACCENT: Record<ConversationMessage['author'], { bg: string; fg: string }> = {
  agent: { bg: colors.sage, fg: colors.bg },
  provider: { bg: colors.clay, fg: colors.bg },
  customer: { bg: colors.t2, fg: colors.tx },
};

export function VoiceNote({ url, author }: { url: string; author: ConversationMessage['author'] }) {
  const { t } = useTranslation();
  const player = useAudioPlayer(url);
  const status = useAudioPlayerStatus(player);
  const playing = !!status?.playing;
  const duration = status && Number.isFinite(status.duration) && status.duration > 0 ? status.duration : null;
  const accent = ACCENT[author];

  const toggle = () => {
    if (playing) {
      player.pause();
    } else {
      // Replay from the start once a previous run finished.
      if (status?.didJustFinish) player.seekTo(0);
      player.play();
    }
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 180 }}>
      <Pressable
        onPress={toggle}
        accessibilityLabel={playing ? t('app_pause_voice') : t('app_play_voice')}
        style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: accent.bg, alignItems: 'center', justifyContent: 'center' }}
      >
        {playing ? (
          <View style={{ flexDirection: 'row', gap: 3 }}>
            <View style={{ width: 3.5, height: 12, borderRadius: 1, backgroundColor: accent.fg }} />
            <View style={{ width: 3.5, height: 12, borderRadius: 1, backgroundColor: accent.fg }} />
          </View>
        ) : (
          <View
            style={{
              width: 0,
              height: 0,
              borderLeftWidth: 11,
              borderTopWidth: 7,
              borderBottomWidth: 7,
              borderLeftColor: accent.fg,
              borderTopColor: 'transparent',
              borderBottomColor: 'transparent',
              marginLeft: 2,
            }}
          />
        )}
      </Pressable>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2, height: 26 }}>
        {WAVE.map((h, i) => (
          <View key={i} style={{ flex: 1, height: h, backgroundColor: accent.bg, borderRadius: 2, opacity: 0.5 }} />
        ))}
      </View>
      {duration != null && (
        <Text style={{ fontSize: 11, color: colors.t3, fontFamily: fonts.body, fontVariant: ['tabular-nums'] }}>
          {formatSeconds(duration)}
        </Text>
      )}
    </View>
  );
}
