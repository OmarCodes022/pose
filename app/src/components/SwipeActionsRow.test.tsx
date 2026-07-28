import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SwipeActionsRow, type SwipeAction } from './SwipeActionsRow';

function actions(overrides: Partial<SwipeAction> = {}): SwipeAction[] {
  return [
    { key: 'pin', label: 'Pin', color: '#9DB4D0', bg: 'rgba(157,180,208,0.14)', width: 70, onPress: jest.fn(), testID: 'action-pin', ...overrides },
    { key: 'archive', label: 'Archive', color: '#DDA588', bg: 'rgba(221,165,136,0.15)', width: 74, onPress: jest.fn(), testID: 'action-archive' },
  ];
}

describe('SwipeActionsRow', () => {
  it('renders the row content and every action label', async () => {
    await render(
      <SwipeActionsRow actions={actions()} testID="row">
        <Text>row content</Text>
      </SwipeActionsRow>,
    );
    expect(screen.getByText('row content')).toBeTruthy();
    expect(screen.getByText('Pin')).toBeTruthy();
    expect(screen.getByText('Archive')).toBeTruthy();
  });

  it('snaps between closed (0) and the exact actions-panel width', async () => {
    await render(
      <SwipeActionsRow actions={actions()} testID="row">
        <Text>row content</Text>
      </SwipeActionsRow>,
    );
    const scroller = screen.getByTestId('row');
    expect(scroller.props.horizontal).toBe(true);
    expect(scroller.props.snapToOffsets).toEqual([0, 144]);
    expect(scroller.props.disableIntervalMomentum).toBe(true);
    expect(scroller.props.decelerationRate).toBe('fast');
  });

  it('defaults an action to the design 70px width in the snap math', async () => {
    const noWidth = actions().map(({ width: _width, ...rest }) => rest);
    await render(
      <SwipeActionsRow actions={noWidth} testID="row">
        <Text>row content</Text>
      </SwipeActionsRow>,
    );
    expect(screen.getByTestId('row').props.snapToOffsets).toEqual([0, 140]);
  });

  it('fires the action onPress when tapped', async () => {
    const acts = actions();
    await render(
      <SwipeActionsRow actions={acts} testID="row">
        <Text>row content</Text>
      </SwipeActionsRow>,
    );
    fireEvent.press(screen.getByTestId('action-pin'));
    expect(acts[0].onPress).toHaveBeenCalledTimes(1);
    expect(acts[1].onPress).not.toHaveBeenCalled();
  });
});
