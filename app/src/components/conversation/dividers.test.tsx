import { fireEvent, render, screen } from '@testing-library/react-native';
import i18n from '../../i18n';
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

// t('new_msgs', { count, n }) must resolve through i18next's plural-suffix
// resources (_one/_other, plus _few/_many for Russian) rather than a
// hand-rolled singular check, so exercise it through the real component at
// both ends of the CLDR categories the app cares about (see the i18n
// README's Plurals section).
describe('UnreadDivider plural resolution', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('renders the English "_other" form at count 5', async () => {
    await render(<UnreadDivider count={5} />);
    expect(screen.getByText('5 new messages')).toBeTruthy();
  });

  it('renders the Russian "_one" form at count 1', async () => {
    await i18n.changeLanguage('ru');
    await render(<UnreadDivider count={1} />);
    expect(screen.getByText('1 новое сообщение')).toBeTruthy();
  });

  it('renders the Russian "_many" form at count 5', async () => {
    await i18n.changeLanguage('ru');
    await render(<UnreadDivider count={5} />);
    expect(screen.getByText('5 новых сообщений')).toBeTruthy();
  });
});
