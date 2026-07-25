import { render, screen } from '@testing-library/react-native';
import { Avatar, avatarTint, initialsFor } from './Avatar';

describe('initialsFor', () => {
  it('takes the first two letters of a single-word name', () => {
    expect(initialsFor('Jamal')).toBe('JA');
  });

  it('takes the first and last initial of a multi-word name', () => {
    expect(initialsFor('Sofia Marchetti')).toBe('SM');
  });

  it('returns a placeholder for an empty name', () => {
    expect(initialsFor('   ')).toBe('?');
  });
});

describe('avatarTint', () => {
  it('is stable for the same name', () => {
    expect(avatarTint('Jamal')).toBe(avatarTint('Jamal'));
  });
});

describe('Avatar', () => {
  it('renders the initials', async () => {
    await render(<Avatar name="Jamal B." />);
    expect(screen.getByText('JB')).toBeTruthy();
  });

  it('renders the status dot when a status colour is given', async () => {
    await render(<Avatar name="Jamal" statusColor="#A8C6A0" testID="dot" />);
    expect(screen.getByTestId('dot')).toBeTruthy();
  });

  it('omits the status dot by default', async () => {
    await render(<Avatar name="Jamal" testID="dot" />);
    expect(screen.queryByTestId('dot')).toBeNull();
  });
});
