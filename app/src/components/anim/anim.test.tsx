import { render, screen } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import {
  AnimatedToggle,
  Blink,
  Entrance,
  FadeSlideIn,
  PressableScale,
  PressScale,
  PulseDot,
  PulseGlow,
  PulseRing,
  PulseView,
  Ring,
  ScreenIn,
  ScrIn,
  SheetUp,
} from './index';

// One canonical smoke test for the shared animation foundation: every helper
// (and every name-alias the screens import) resolves and mounts. Animation
// timing itself is not asserted (loops run off-thread and no-op in the test
// renderer); these guard the public surface the seven design screens use.
describe('anim foundation', () => {
  it('mounts every entrance alias', async () => {
    await render(
      <View>
        <Entrance testID="e"><Text>a</Text></Entrance>
        <ScrIn testID="s"><Text>b</Text></ScrIn>
        <ScreenIn testID="si"><Text>c</Text></ScreenIn>
        <FadeSlideIn testID="f" fade={false}><Text>d</Text></FadeSlideIn>
      </View>,
    );
    ['e', 's', 'si', 'f'].forEach((id) => expect(screen.getByTestId(id)).toBeTruthy());
  });

  it('mounts pulse helpers (dot + wrapper + alias)', async () => {
    await render(
      <View>
        <PulseDot testID="dot" color="#A8C6A0" />
        <PulseView testID="pv" period={1200}><Text>x</Text></PulseView>
        <PulseGlow testID="pg" duration={1600}><Text>y</Text></PulseGlow>
      </View>,
    );
    ['dot', 'pv', 'pg'].forEach((id) => expect(screen.getByTestId(id)).toBeTruthy());
  });

  it('mounts ring + its alias, blink, sheet', async () => {
    await render(
      <View>
        <Ring testID="ring" color="#A8C6A0" />
        <PulseRing color="#A8C6A0" />
        <Blink testID="blink"><Text>|</Text></Blink>
        <SheetUp testID="sheet"><Text>sheet</Text></SheetUp>
      </View>,
    );
    ['ring', 'blink', 'sheet'].forEach((id) => expect(screen.getByTestId(id)).toBeTruthy());
  });

  it('mounts press-feedback + toggle variants', async () => {
    await render(
      <View>
        <PressableScale testID="ps" onPress={() => {}}><Text>tap</Text></PressableScale>
        <PressScale testID="pc" onPress={() => {}}><Text>tap</Text></PressScale>
        <AnimatedToggle testID="tg-value" value onPress={() => {}} />
        <AnimatedToggle testID="tg-on" on trackOn="#A8C6A0" trackOff="#333" />
      </View>,
    );
    ['ps', 'pc', 'tg-value', 'tg-on'].forEach((id) => expect(screen.getByTestId(id)).toBeTruthy());
  });
});
