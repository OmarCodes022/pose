import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AudioModule } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import type { ApiClient } from '../../api/client';
import type { ConversationMessage } from '../../api/conversationDetail';
import { sendManualMessage } from '../../api/takeover';
import { ComposeBar } from './ComposeBar';

jest.mock('../../api/takeover');
jest.mock('../../api/media');
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
}));
const mockRecorder = { prepareToRecordAsync: jest.fn(async () => {}), record: jest.fn(), stop: jest.fn(async () => {}), uri: null };
jest.mock('expo-audio', () => ({
  useAudioRecorder: jest.fn(() => mockRecorder),
  AudioModule: { requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })) },
  setAudioModeAsync: jest.fn(async () => {}),
  RecordingPresets: { HIGH_QUALITY: {} },
}));

const client = { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } as unknown as ApiClient;
const onSent = jest.fn();
const onClearReply = jest.fn();

function replyMessage(): ConversationMessage {
  return {
    message_id: 'm1',
    author: 'customer',
    kind: 'text',
    content: 'quel horaire ?',
    sent_at: '2026-01-01T10:00:00Z',
    wa_message_id: 'wa1',
    deleted_at: null,
    media_url: null,
    status: null,
    quoted_wa_message_id: null,
    reactions: [],
  };
}

function renderBar(replyTo: ConversationMessage | null = null) {
  return render(
    <ComposeBar
      conversationId="c1"
      client={client}
      onSent={onSent}
      bottomInset={0}
      replyTo={replyTo}
      onClearReply={onClearReply}
      customerName="Jamal B."
    />,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  (AudioModule.requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
});

describe('ComposeBar', () => {
  it('shows the WhatsApp channel pill and swaps mic for the send arrow once text is typed', async () => {
    await renderBar();

    expect(screen.getByText('WhatsApp')).toBeTruthy();
    expect(screen.getByLabelText('Record voice note')).toBeTruthy();
    expect(screen.queryByLabelText('Send')).toBeNull();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Message… (typing takes over)'), 'salut');
    });
    expect(screen.getByLabelText('Send')).toBeTruthy();
    expect(screen.queryByLabelText('Record voice note')).toBeNull();
  });

  it('sends the trimmed text with the staged reply id and clears both', async () => {
    (sendManualMessage as jest.Mock).mockResolvedValue({ message_id: 'm2' });
    await renderBar(replyMessage());

    // The reply preview names the quoted author and offers a cancel.
    expect(screen.getByText('Jamal B.')).toBeTruthy();
    expect(screen.getByText('quel horaire ?')).toBeTruthy();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Message… (typing takes over)'), '  à 15h  ');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });

    await waitFor(() => expect(sendManualMessage).toHaveBeenCalledWith(client, 'c1', 'à 15h', 'm1'));
    expect(onClearReply).toHaveBeenCalled();
    expect(onSent).toHaveBeenCalled();
  });

  it('cancelling the reply preview clears the staged quote', async () => {
    await renderBar(replyMessage());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Cancel reply'));
    });
    expect(onClearReply).toHaveBeenCalled();
  });

  it('starts and cancels a recording, tearing the row back down', async () => {
    await renderBar();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Record voice note'));
    });

    await waitFor(() => expect(screen.getByLabelText('Cancel recording')).toBeTruthy());
    expect(mockRecorder.prepareToRecordAsync).toHaveBeenCalled();
    expect(mockRecorder.record).toHaveBeenCalled();
    expect(screen.getByText('0:00')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Cancel recording'));
    });
    await waitFor(() => expect(screen.getByPlaceholderText('Message… (typing takes over)')).toBeTruthy());
    expect(mockRecorder.stop).toHaveBeenCalled();
  });

  it('ticks the recording timer once per second', async () => {
    jest.useFakeTimers();
    try {
      await renderBar();
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Record voice note'));
      });
      expect(screen.getByText('0:00')).toBeTruthy();

      await act(async () => {
        jest.advanceTimersByTime(2000);
      });
      expect(screen.getByText('0:02')).toBeTruthy();

      await act(async () => {
        fireEvent.press(screen.getByLabelText('Cancel recording'));
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('sending a recording surfaces the transport gap instead of faking a message', async () => {
    await renderBar();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Record voice note'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send voice note'));
    });

    await waitFor(() => expect(screen.getByText("Voice notes can't be sent yet.")).toBeTruthy());
    expect(sendManualMessage).not.toHaveBeenCalled();
  });

  it('refuses to record without microphone permission and says why', async () => {
    (AudioModule.requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    await renderBar();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Record voice note'));
    });

    await waitFor(() => expect(screen.getByText('Microphone access is needed to record.')).toBeTruthy());
    expect(mockRecorder.record).not.toHaveBeenCalled();
  });

  it('opens the attach sheet from + and surfaces the location transport gap', async () => {
    await renderBar();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Attach'));
    });
    expect(screen.getByText('Photo')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Location'));
    });
    await waitFor(() => expect(screen.getByText("Location sharing isn't available yet.")).toBeTruthy());
  });

  it('does nothing when the photo permission is denied', async () => {
    (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false });
    await renderBar();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Attach'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Photo'));
    });

    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  });
});
