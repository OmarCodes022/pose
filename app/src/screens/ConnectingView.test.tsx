import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ConnectingView } from './WhatsAppStatusScreen';

// Isolated from WhatsAppStatusScreen's react-query wiring. The timeout
// is injected as a tiny real delay so the escape can be asserted with a
// normal waitFor, rather than fighting fake timers against concurrent
// rendering.
describe('ConnectingView', () => {
  it('shows the waiting spinner before the timeout', async () => {
    await render(<ConnectingView isLinking={false} onStartOver={jest.fn()} timeoutMs={100_000} />);
    expect(screen.getByText('Waiting for a code...')).toBeTruthy();
    expect(screen.queryByText('Start over')).toBeNull();
  });

  it('offers a Start over escape once the connecting timeout elapses', async () => {
    const onStartOver = jest.fn();
    await render(<ConnectingView isLinking={false} onStartOver={onStartOver} timeoutMs={10} />);

    await waitFor(() => expect(screen.getByText('This is taking longer than expected.')).toBeTruthy());
    fireEvent.press(screen.getByText('Start over'));
    expect(onStartOver).toHaveBeenCalled();
  });
});
