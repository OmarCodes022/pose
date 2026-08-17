import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useAudioPlayerStatus } from 'expo-audio';
import { VoiceNote } from './VoiceNote';

const mockPlayer = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn() };
jest.mock('expo-audio', () => ({
  useAudioPlayer: jest.fn(() => mockPlayer),
  useAudioPlayerStatus: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: false, duration: 8, currentTime: 0, didJustFinish: false });
});

describe('VoiceNote', () => {
  it('renders the 22-bar waveform', async () => {
    await render(<VoiceNote url="https://example.test/n.ogg" author="customer" />);

    expect(screen.getByTestId('voice-wave')).toBeTruthy();
    expect(screen.getAllByTestId('voice-wave-bar')).toHaveLength(22);
  });

  it('plays on tap and shows the total duration when idle', async () => {
    await render(<VoiceNote url="https://example.test/n.ogg" author="customer" />);

    expect(screen.getByText('0:08')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Play voice note'));
    });
    expect(mockPlayer.play).toHaveBeenCalled();
  });

  it('shows the play head (position) instead of the total while playing', async () => {
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: true, duration: 30, currentTime: 5, didJustFinish: false });
    await render(<VoiceNote url="https://example.test/n.ogg" author="agent" />);

    expect(screen.getByText('0:05')).toBeTruthy();
    expect(screen.queryByText('0:30')).toBeNull();
  });

  it('pauses when already playing', async () => {
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: true, duration: 8, currentTime: 2, didJustFinish: false });
    await render(<VoiceNote url="https://example.test/n.ogg" author="agent" />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Pause voice note'));
    });
    expect(mockPlayer.pause).toHaveBeenCalled();
  });

  it('rewinds before replaying a finished note and hides an unknown duration', async () => {
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: false, duration: 0, currentTime: 0, didJustFinish: true });
    await render(<VoiceNote url="https://example.test/n.ogg" author="provider" />);

    expect(screen.queryByText(/^\d+:\d{2}$/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Play voice note'));
    });
    expect(mockPlayer.seekTo).toHaveBeenCalledWith(0);
    expect(mockPlayer.play).toHaveBeenCalled();
  });

  // Regression coverage for #9: the waveform used to pulse on a fixed 900ms
  // loop that ran identically regardless of where playback actually was.
  describe('progress-driven waveform', () => {
    it('keeps every bar at a flat, non-animated .5 opacity while idle (no position to show yet)', async () => {
      await render(<VoiceNote url="https://example.test/n.ogg" author="customer" />);

      for (const bar of screen.getAllByTestId('voice-wave-bar')) {
        const style = Object.assign({}, ...[bar.props.style].flat(Infinity));
        expect(style.opacity).toBe(0.5);
      }
    });

    it('keeps 22 bars and the correct m:ss position label as real playback advances tick by tick', async () => {
      (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: true, duration: 20, currentTime: 1, didJustFinish: false });
      const { rerender } = await render(<VoiceNote url="https://example.test/n.ogg" author="agent" />);
      expect(screen.getByText('0:01')).toBeTruthy();
      expect(screen.getAllByTestId('voice-wave-bar')).toHaveLength(22);

      // A later status tick reporting more elapsed time (the only thing that
      // can move the waveform - there is no independent client-side timer).
      (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: true, duration: 20, currentTime: 12, didJustFinish: false });
      await rerender(<VoiceNote url="https://example.test/n.ogg" author="agent" />);
      expect(screen.getByText('0:12')).toBeTruthy();
      expect(screen.queryByText('0:01')).toBeNull();
      expect(screen.getAllByTestId('voice-wave-bar')).toHaveLength(22);
    });

    it('drives the playing style off the shared progress value (carries a transform), unlike the flat idle style', async () => {
      (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: true, duration: 20, currentTime: 10, didJustFinish: false });
      await render(<VoiceNote url="https://example.test/n.ogg" author="agent" />);

      const [firstBar] = screen.getAllByTestId('voice-wave-bar');
      const style = Object.assign({}, ...[firstBar.props.style].flat(Infinity));
      expect(style.transform).toBeTruthy();
    });

    it('does not crash and keeps 22 bars when playback reports before duration/position are known', async () => {
      (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: true, duration: 0, currentTime: 0, didJustFinish: false });
      await render(<VoiceNote url="https://example.test/n.ogg" author="agent" />);

      expect(screen.getAllByTestId('voice-wave-bar')).toHaveLength(22);
    });

    it('freezes the fill at the real play head while paused (bars keep position, not reset to flat)', async () => {
      // Paused halfway (10s of 20s): early bars read as played, late bars stay
      // flat - a static snapshot of the true position, never a collapse to 0.
      (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: false, duration: 20, currentTime: 10, didJustFinish: false });
      await render(<VoiceNote url="https://example.test/n.ogg" author="agent" />);

      const bars = screen.getAllByTestId('voice-wave-bar');
      const opacityOf = (node: (typeof bars)[number]) => Object.assign({}, ...[node.props.style].flat(Infinity)).opacity;
      // First bar is well before the 50% head -> lit; last bar is past it -> flat.
      expect(opacityOf(bars[0])).toBe(1);
      expect(opacityOf(bars[bars.length - 1])).toBe(0.5);
      // A paused fill is a static number, never an Animated interpolation.
      expect(typeof opacityOf(bars[0])).toBe('number');
    });
  });
});
