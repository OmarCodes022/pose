import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { render, screen } from '@testing-library/react-native';
import { SmsSettingsScreen } from './SmsSettingsScreen';

const Stack = createNativeStackNavigator();

function renderSms() {
  return render(
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="SmsSettings" component={SmsSettingsScreen} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
}

describe('SmsSettingsScreen', () => {
  it('renders the honest not-connected SMS state', async () => {
    await renderSms();

    expect(screen.getByText('SMS line')).toBeTruthy();
    expect(screen.getByText('Not connected yet')).toBeTruthy();
  });

  it('renders the SMS number row with an honest placeholder value', async () => {
    await renderSms();

    expect(screen.getByText('SMS number')).toBeTruthy();
    expect(screen.getByText('Not set up')).toBeTruthy();
  });
});
