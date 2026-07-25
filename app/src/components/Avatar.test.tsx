import { render, screen } from '@testing-library/react-native';
import { Avatar, initialsFor, tintFor } from './Avatar';

describe('Avatar', () => {
  it('renders the two-letter initials for a full name', async () => {
    await render(<Avatar name="Jamal Benali" />);
    expect(screen.getByText('JB')).toBeTruthy();
  });

  it('derives a stable tint from the same name', () => {
    expect(tintFor('Jamal Benali')).toBe(tintFor('Jamal Benali'));
  });

  it('handles single-word and empty names', () => {
    expect(initialsFor('Camille')).toBe('CA');
    expect(initialsFor('   ')).toBe('?');
  });
});
