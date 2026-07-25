import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { Fab } from './Fab';

describe('Fab', () => {
  it('renders its children', async () => {
    await render(
      <Fab onPress={() => {}} testID="fab">
        <Text>+</Text>
      </Fab>,
    );
    expect(screen.getByText('+')).toBeTruthy();
  });

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(
      <Fab onPress={onPress} testID="fab">
        <Text>+</Text>
      </Fab>,
    );
    fireEvent.press(screen.getByTestId('fab'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
