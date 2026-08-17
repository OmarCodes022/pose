import { useEffect, useState } from 'react';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useTranslation } from 'react-i18next';
import { Animated, Easing, Pressable, Text, View } from 'react-native';
import type { ConversationMessage } from '../../api/conversationDetail';
import { colors, fonts } from '../../theme';
import { formatSeconds, WAVE } from './meta';

// A voice-note bubble body (design: m.isAudio): a 34px play circle tinted by
// author (sage AI / clay you / t2 customer), the 22-bar waveform, and the
// duration. Playback is real (expo-audio): the label reads the play head while
// playing and the total clip length when idle. The waveform is real too - no
// generic timer-driven pulse: each bar's "played" cutover is a fraction
// (i+1)/22 of the clip, and a single shared driver eases toward the actual
// currentTime/duration ratio on every status tick, so the fill always tracks
// where playback really is. When paused the bars hold a static fill frozen at
// the real play head (they do not reset), and sit flat at .5 opacity only
// before anything has played (position 0).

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
  // expo-audio's AudioStatus reports SECONDS (not millis): `duration` is the
  // clip length (null until metadata loads), `currentTime` the play head.
  const duration = status && Number.isFinite(status.duration) && status.duration > 0 ? status.duration : null;
  const position = status && Number.isFinite(status.currentTime) && status.currentTime >= 0 ? status.currentTime : 0;
  const accent = ACCENT[author];
  // How much of the clip has actually played, 0..1 - the one real driver of
  // the waveform below. This only moves when expo-audio reports a new
  // currentTime, never on its own, so the fill can't drift from the audio.
  const progress = duration ? Math.min(1, position / duration) : 0;

  // A shared driver eases toward the real `progress` on every status tick;
  // each bar (below) reads its own slice of it, so the "played" run sweeps
  // in step with the actual audio instead of a canned, position-independent
  // pulse. Only runs while playing; paused bars ignore it entirely (idle
  // style below is a flat constant), and the in-flight tween is cancelled on
  // the next tick, on pause, and on unmount (the effect cleanup fires on all
  // three), so no animation is ever left running underneath a stopped clip.
  const [wave] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!playing) return;
    const tween = Animated.timing(wave, { toValue: progress, duration: 200, easing: Easing.linear, useNativeDriver: true });
    tween.start();
    return () => tween.stop();
  }, [playing, progress, wave]);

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
      <View testID="voice-wave" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2, height: 26 }}>
        {WAVE.map((h, i) => {
          // This bar's own slice of the clip: [i/22, (i+1)/22). Once the
          // shared `wave` driver (real playback progress) sweeps past it,
          // the bar reads as played - a left-to-right fill timed to the
          // actual audio, not a fixed-duration decorative loop. While paused
          // (or idle) the bar shows a static fill: lit if the real play head
          // is already past its start, flat .5 otherwise - so a paused clip
          // keeps its position instead of collapsing back to empty, and a
          // not-yet-started one (progress 0) stays entirely flat.
          const barStart = i / WAVE.length;
          const barEnd = (i + 1) / WAVE.length;
          const pulse = playing
            ? {
                opacity: wave.interpolate({ inputRange: [barStart, barEnd], outputRange: [0.5, 1], extrapolate: 'clamp' }),
                transform: [{ scaleY: wave.interpolate({ inputRange: [barStart, barEnd], outputRange: [1, 1.3], extrapolate: 'clamp' }) }],
              }
            : { opacity: progress > barStart ? 1 : 0.5 };
          return (
            <Animated.View
              key={i}
              testID="voice-wave-bar"
              style={[{ flex: 1, height: h, backgroundColor: accent.bg, borderRadius: 2 }, pulse]}
            />
          );
        })}
      </View>
      {duration != null && (
        <Text style={{ fontSize: 11, color: colors.t3, fontFamily: fonts.body, fontVariant: ['tabular-nums'] }}>
          {formatSeconds(playing ? position : duration)}
        </Text>
      )}
    </View>
  );
}
