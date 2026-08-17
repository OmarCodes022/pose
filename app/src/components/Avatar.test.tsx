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
  it('renders a neutral photo placeholder by default (no initials)', async () => {
    await render(<Avatar name="Jamal B." />);
    expect(screen.getByTestId('avatar-placeholder')).toBeTruthy();
    expect(screen.queryByTestId('avatar-photo')).toBeNull();
    expect(screen.queryByText('JB')).toBeNull();
  });

  it('renders the photo as an Image when photoUrl is set', async () => {
    await render(<Avatar name="Jamal B." photoUrl="https://example.com/p.jpg" />);
    const image = screen.getByTestId('avatar-photo');
    expect(image).toBeTruthy();
    expect(image.props.source).toEqual({ uri: 'https://example.com/p.jpg' });
    expect(screen.queryByTestId('avatar-placeholder')).toBeNull();
  });

  it('falls back to the placeholder when photoUrl is null', async () => {
    await render(<Avatar name="Jamal" photoUrl={null} />);
    expect(screen.getByTestId('avatar-placeholder')).toBeTruthy();
    expect(screen.queryByTestId('avatar-photo')).toBeNull();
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
