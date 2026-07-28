import { render, screen } from '@testing-library/react-native';
import { ArchiveGlyph, MarkGlyph, MuteGlyph, PinGlyph } from './InboxGlyphs';

describe('InboxGlyphs', () => {
  it('renders each glyph', async () => {
    await render(
      <>
        <PinGlyph testID="pin" />
        <MuteGlyph testID="mute" />
        <MarkGlyph testID="mark" />
        <ArchiveGlyph testID="archive" />
      </>,
    );
    expect(screen.getByTestId('pin')).toBeTruthy();
    expect(screen.getByTestId('mute')).toBeTruthy();
    expect(screen.getByTestId('mark')).toBeTruthy();
    expect(screen.getByTestId('archive')).toBeTruthy();
  });

  it('sizes the pin from its size prop (row marker 11, swipe action 12)', async () => {
    await render(
      <>
        <PinGlyph testID="marker" />
        <PinGlyph testID="action" size={12} stroke={2} color="#9DB4D0" />
      </>,
    );
    expect(screen.getByTestId('marker')).toHaveStyle({ width: 11, height: 11, borderWidth: 1.6 });
    expect(screen.getByTestId('action')).toHaveStyle({ width: 12, height: 12, borderWidth: 2, borderColor: '#9DB4D0' });
  });
});
