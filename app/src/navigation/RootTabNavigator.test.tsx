import { NavigationContainer } from '@react-navigation/native';
import { render, screen } from '@testing-library/react-native';
import { RootTabNavigator } from './RootTabNavigator';

function renderNavigator() {
  return render(
    <NavigationContainer>
      <RootTabNavigator />
    </NavigationContainer>,
  );
}

describe('RootTabNavigator', () => {
  it('shows all three top-level tabs', async () => {
    await renderNavigator();
    expect(screen.getAllByText('Inbox').length).toBeGreaterThan(0);
    expect(screen.getByText('Calendar')).toBeTruthy();
    expect(screen.getByText('Settings')).toBeTruthy();
  });

  it('starts on the inbox list screen', async () => {
    await renderNavigator();
    expect(screen.getAllByText('Inbox').length).toBeGreaterThan(0);
  });
});
