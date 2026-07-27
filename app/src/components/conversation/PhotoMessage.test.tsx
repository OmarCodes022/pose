import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PhotoMessage, PhotoPlaceholder } from './PhotoMessage';

describe('PhotoPlaceholder', () => {
  it('shows the mono PHOTO tag and the caption', async () => {
    await render(<PhotoPlaceholder caption="voila" />);
    expect(screen.getByText('PHOTO')).toBeTruthy();
    expect(screen.getByText('voila')).toBeTruthy();
  });
});

describe('PhotoMessage', () => {
  it('renders the image and opens/closes the full-screen lightbox', async () => {
    await render(<PhotoMessage url="https://example.test/p.jpg" caption="cap" />);

    expect(screen.getByTestId('message-image').props.source).toEqual({ uri: 'https://example.test/p.jpg' });
    expect(screen.queryByTestId('message-image-full')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open photo'));
    });
    expect(screen.getByTestId('message-image-full').props.source).toEqual({ uri: 'https://example.test/p.jpg' });

    // The lightbox closes from its ✕ button.
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Close'));
    });
    expect(screen.queryByTestId('message-image-full')).toBeNull();
  });

  it('falls back to the placeholder when the image errors', async () => {
    await render(<PhotoMessage url="https://example.test/expired.jpg" caption="cap" />);
    await act(async () => {
      fireEvent(screen.getByTestId('message-image'), 'error', { nativeEvent: { error: 'load failed' } });
    });
    expect(screen.getByText('PHOTO')).toBeTruthy();
    expect(screen.queryByTestId('message-image')).toBeNull();
    expect(screen.getByText('cap')).toBeTruthy();
  });
});
