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
  (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: false, duration: 8, didJustFinish: false });
});

describe('VoiceNote', () => {
  it('plays on tap and shows the duration from the loaded file', async () => {
    await render(<VoiceNote url="https://example.test/n.ogg" author="customer" />);

    expect(screen.getByText('0:08')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Play voice note'));
    });
    expect(mockPlayer.play).toHaveBeenCalled();
  });

  it('pauses when already playing', async () => {
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: true, duration: 8, didJustFinish: false });
    await render(<VoiceNote url="https://example.test/n.ogg" author="agent" />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Pause voice note'));
    });
    expect(mockPlayer.pause).toHaveBeenCalled();
  });

  it('rewinds before replaying a finished note and hides an unknown duration', async () => {
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: false, duration: 0, didJustFinish: true });
    await render(<VoiceNote url="https://example.test/n.ogg" author="provider" />);

    expect(screen.queryByText(/^\d+:\d{2}$/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Play voice note'));
    });
    expect(mockPlayer.seekTo).toHaveBeenCalledWith(0);
    expect(mockPlayer.play).toHaveBeenCalled();
  });
});
