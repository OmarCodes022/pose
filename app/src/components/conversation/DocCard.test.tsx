import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { DocCard } from './DocCard';

describe('DocCard', () => {
  it('shows the PDF thumb, name and optional size, and opens the file', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<DocCard name="devis-massage.pdf" sizeLabel="182 Ko" url="https://example.test/devis.pdf" />);

    expect(screen.getByText('PDF')).toBeTruthy();
    expect(screen.getByText('devis-massage.pdf')).toBeTruthy();
    expect(screen.getByText('182 Ko')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open devis-massage.pdf'));
    });
    expect(openUrlSpy).toHaveBeenCalledWith('https://example.test/devis.pdf');
    openUrlSpy.mockRestore();
  });

  it('renders without a size and stays inert without a url', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<DocCard name="contrat.pdf" url={null} />);

    expect(screen.getByText('contrat.pdf')).toBeTruthy();
    expect(screen.queryByText('182 Ko')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open contrat.pdf'));
    });
    expect(openUrlSpy).not.toHaveBeenCalled();
    openUrlSpy.mockRestore();
  });
});
