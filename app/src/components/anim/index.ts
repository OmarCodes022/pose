// Shared posé animation foundation, built on RN `Animated` (the app has no
// reanimated/moti). Each helper maps 1:1 to a design keyframe. The seven
// design-pass screens each named the same helpers slightly differently; this
// barrel exposes one canonical implementation per concept plus the aliases
// every screen imports, so there is a single source of truth per animation.
//
//   scrIn        -> Entrance   (mount fade + rise)   aliases: ScrIn, ScreenIn, FadeSlideIn
//   pulseGlow    -> PulseDot   (self-contained dot)
//                   PulseView  (wraps arbitrary content)   alias: PulseGlow
//   ring         -> Ring       (expanding fading ring)     alias: PulseRing
//   blink        -> Blink      (typing/cursor fade)
//   sheetUp      -> SheetUp    (bottom-sheet slide-up)
//   transition:.2s -> PressableScale (Pressable) / PressScale (container+inner)
//                     usePressScale (hook)
//   the pill switch -> AnimatedToggle

// Entrance (scrIn) + its aliases
export { Entrance, Entrance as ScrIn, Entrance as ScreenIn, Entrance as FadeSlideIn } from './Entrance';
export { useEntrance, type EntranceConfig } from './useEntrance';

// Pulse (pulseGlow)
export { PulseDot } from './PulseDot';
export { PulseView, PulseView as PulseGlow, usePulse } from './PulseView';

// Ring + its alias
export { Ring, Ring as PulseRing } from './Ring';

// Blink + SheetUp
export { Blink } from './Blink';
export { SheetUp } from './SheetUp';

// Press feedback (transition:.2s)
export { PressableScale } from './PressableScale';
export { PressScale } from './PressScale';
export { usePressScale } from './usePressScale';

// Animated pill switch
export { AnimatedToggle } from './AnimatedToggle';
