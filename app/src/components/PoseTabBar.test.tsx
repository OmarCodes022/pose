import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import i18n from '../i18n';
import fr from '../i18n/fr.json';
import { colors } from '../theme';
import { PoseTabBar } from './PoseTabBar';

// Unit test with a fabricated tab state - RootTabNavigator.test covers the
// integrated bar. Only the fields PoseTabBar reads are provided.
function makeProps(index = 0) {
  const emit = jest.fn(() => ({ defaultPrevented: false }));
  const navigate = jest.fn();
  const props = {
    state: {
      index,
      routes: [
        { key: 'inbox-1', name: 'InboxStack' },
        { key: 'calendar-1', name: 'Calendar' },
        { key: 'settings-1', name: 'Settings' },
      ],
    },
    navigation: { emit, navigate },
  } as unknown as BottomTabBarProps;
  return { props, emit, navigate };
}

describe('PoseTabBar', () => {
  it('renders the three prototype labels', async () => {
    const { props } = makeProps();
    await render(<PoseTabBar {...props} />);
    expect(screen.getByText('Inbox')).toBeTruthy();
    expect(screen.getByText('Calendar')).toBeTruthy();
    expect(screen.getByText('Settings')).toBeTruthy();
  });

  it('tints the active tab sage and the rest t3', async () => {
    const { props } = makeProps(0);
    await render(<PoseTabBar {...props} />);
    expect(screen.getByText('Inbox').props.style.color).toBe(colors.sage);
    expect(screen.getByText('Calendar').props.style.color).toBe(colors.t3);
    expect(screen.getByText('Settings').props.style.color).toBe(colors.t3);
    expect(screen.getByTestId('tab-InboxStack').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('tab-Settings').props.accessibilityState?.selected).toBe(false);
  });

  it('navigates on pressing an inactive tab', async () => {
    const { props, emit, navigate } = makeProps(0);
    await render(<PoseTabBar {...props} />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('tab-Settings'));
    });
    expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'settings-1', canPreventDefault: true });
    expect(navigate).toHaveBeenCalledWith('Settings');
  });

  it('does not re-navigate to the already-active tab', async () => {
    const { props, navigate } = makeProps(2);
    await render(<PoseTabBar {...props} />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('tab-Settings'));
    });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('renders the fr labels with no English fallback when the app language is French', async () => {
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
    try {
      const { props } = makeProps();
      await render(<PoseTabBar {...props} />);
      expect(screen.getByText(fr.inbox)).toBeTruthy();
      expect(screen.getByText(fr.calendar)).toBeTruthy();
      expect(screen.getByText(fr.settings)).toBeTruthy();
      expect(screen.queryByText('Inbox')).toBeNull();
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });
});
