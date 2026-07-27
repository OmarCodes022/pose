import { fireEvent, render, screen } from '@testing-library/react-native';
import { DateDivider, UnreadDivider } from './dividers';

describe('DateDivider', () => {
  it('renders the day label', async () => {
    await render(<DateDivider label="Today" />);
    expect(screen.getByText('Today')).toBeTruthy();
  });
});

describe('UnreadDivider', () => {
  it('renders the plural count label', async () => {
    await render(<UnreadDivider count={3} />);
    expect(screen.getByText('3 new messages')).toBeTruthy();
  });

  it('renders the singular label for one unread message', async () => {
    await render(<UnreadDivider count={1} />);
    expect(screen.getByText('1 new message')).toBeTruthy();
  });

  it('reports its layout so the screen can scroll to it', async () => {
    const onLayout = jest.fn();
    await render(<UnreadDivider count={2} onLayout={onLayout} />);
    fireEvent(screen.getByTestId('unread-divider'), 'layout', { nativeEvent: { layout: { y: 42 } } });
    expect(onLayout).toHaveBeenCalled();
  });
});
