import { render, screen } from '@testing-library/react-native';
import { colors } from '../../theme';
import { CallLogCard, callDirectionFor } from './CallLogCard';

describe('callDirectionFor', () => {
  it('maps the system content values and rejects anything else', async () => {
    expect(callDirectionFor('missed_call')).toBe('missed');
    expect(callDirectionFor('incoming_call')).toBe('incoming');
    expect(callDirectionFor('outgoing_call')).toBe('outgoing');
    expect(callDirectionFor('something_else')).toBeNull();
    expect(callDirectionFor(null)).toBeNull();
  });
});

describe('CallLogCard', () => {
  it.each([
    ['missed', 'Missed call', colors.danger],
    ['incoming', 'Incoming call', colors.sage],
    ['outgoing', 'Outgoing call', colors.blue],
  ] as const)('tints the %s direction with its accent', async (direction, title, accent) => {
    await render(<CallLogCard direction={direction} sentAt="2026-01-01T13:50:00Z" />);
    const label = screen.getByText(title);
    expect(label.props.style).toEqual(expect.objectContaining({ color: accent }));
    // The card also carries the call time.
    expect(screen.getByText(/^\d{2}:\d{2}$/)).toBeTruthy();
  });
});
