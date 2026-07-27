import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { LocationCard } from './LocationCard';

describe('LocationCard', () => {
  it('shows the coordinates and opens the maps app on tap', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<LocationCard content="48.8566,2.3522" />);

    expect(screen.getByText('48.8566, 2.3522')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open location'));
    });
    expect(openUrlSpy).toHaveBeenCalledWith('https://maps.google.com/?q=48.8566,2.3522');
    openUrlSpy.mockRestore();
  });

  it('degrades gracefully for malformed coordinates', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<LocationCard content="not-coords" />);

    expect(screen.getByText('Location unavailable')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open location'));
    });
    expect(openUrlSpy).not.toHaveBeenCalled();
    openUrlSpy.mockRestore();
  });
});
