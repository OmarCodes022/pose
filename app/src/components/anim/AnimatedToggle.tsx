import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable } from 'react-native';
import { colors, shadows } from '../../theme';

// The posé pill switch, animated. The web prototype swaps justify-content +
// track colour instantly; here the knob eases across (translateX) and the
// track cross-fades over ~.2s. One `Animated` value (0 off -> 1 on) drives
// both, so it runs on the JS driver (colour interpolation is not native).
//
// Unifies two call styles:
//   - state via `value` OR `on`
//   - pass `onPress` and this renders its own Pressable; omit it and this
//     renders a bare view for a caller that supplies its own Pressable
//   - geometry (width/height/knobSize/padding) is overridable; colours accept
//     either onColor/offColor or trackOn/trackOff names
export function AnimatedToggle({
  value,
  on,
  onPress,
  disabled,
  testID,
  width = 46,
  height = 27,
  knobSize = 22,
  padding = 2.5,
  onColor,
  offColor,
  trackOn,
  trackOff,
  knobColor = colors.white,
}: {
  value?: boolean;
  on?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
  width?: number;
  height?: number;
  knobSize?: number;
  padding?: number;
  onColor?: string;
  offColor?: string;
  trackOn?: string;
  trackOff?: string;
  knobColor?: string;
}) {
  const isOn = on ?? value ?? false;
  const trackOnColor = trackOn ?? onColor ?? colors.sage;
  const trackOffColor = trackOff ?? offColor ?? colors.s3;

  const [p] = useState(() => new Animated.Value(isOn ? 1 : 0));
  const mounted = useRef(false);

  useEffect(() => {
    // Skip the mount run (value already starts correct); animate on change.
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const anim = Animated.timing(p, { toValue: isOn ? 1 : 0, duration: 200, useNativeDriver: false });
    anim.start();
    return () => anim.stop();
  }, [isOn, p]);

  const travel = width - padding * 2 - knobSize;

  const track = (
    <Animated.View
      testID={onPress ? undefined : testID}
      style={{
        width,
        height,
        borderRadius: height / 2,
        justifyContent: 'center',
        paddingHorizontal: padding,
        backgroundColor: p.interpolate({ inputRange: [0, 1], outputRange: [trackOffColor, trackOnColor] }),
      }}
    >
      <Animated.View
        style={{
          width: knobSize,
          height: knobSize,
          borderRadius: knobSize / 2,
          backgroundColor: knobColor,
          boxShadow: shadows.knob,
          transform: [{ translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, travel] }) }],
        }}
      />
    </Animated.View>
  );

  if (!onPress) return track;
  return (
    <Pressable testID={testID} onPress={onPress} disabled={disabled} hitSlop={6}>
      {track}
    </Pressable>
  );
}
