import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { SettingsStackParamList } from '../navigation/types';
import { SettingsScreen } from './SettingsScreen';

const Stack = createNativeStackNavigator<SettingsStackParamList>();

function probe(name: string) {
  return function Probe() {
    return <Text>probe:{name}</Text>;
  };
}

function renderSettingsHome() {
  return render(
    <NavigationContainer>
      <Stack.Navigator initialRouteName="SettingsHome">
        <Stack.Screen name="SettingsHome" component={SettingsScreen} />
        <Stack.Screen name="Services" component={probe('services')} />
        <Stack.Screen name="Hours" component={probe('hours')} />
        <Stack.Screen name="TenantSettings" component={probe('tenant')} />
        <Stack.Screen name="FlowEditor" component={probe('flow')} />
        <Stack.Screen name="DataPrivacy" component={probe('privacy')} />
        <Stack.Screen name="WhatsAppStatus" component={probe('whatsapp')} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
}

describe('SettingsScreen', () => {
  it('renders links to each settings area', async () => {
    await renderSettingsHome();

    expect(screen.getByText('Services')).toBeTruthy();
    expect(screen.getByText('Hours')).toBeTruthy();
    expect(screen.getByText('Languages & behavior')).toBeTruthy();
    expect(screen.getByText('Conversation flow')).toBeTruthy();
    expect(screen.getByText('Data & privacy')).toBeTruthy();
    expect(screen.getByText('WhatsApp')).toBeTruthy();
  });

  it('navigates to Services', async () => {
    await renderSettingsHome();

    await act(async () => {
      fireEvent.press(screen.getByText('Services'));
    });

    await waitFor(() => expect(screen.getByText('probe:services')).toBeTruthy());
  });

  it('navigates to Hours', async () => {
    await renderSettingsHome();

    await act(async () => {
      fireEvent.press(screen.getByText('Hours'));
    });

    await waitFor(() => expect(screen.getByText('probe:hours')).toBeTruthy());
  });

  it('navigates to Languages & behavior', async () => {
    await renderSettingsHome();

    await act(async () => {
      fireEvent.press(screen.getByText('Languages & behavior'));
    });

    await waitFor(() => expect(screen.getByText('probe:tenant')).toBeTruthy());
  });

  it('navigates to Conversation flow', async () => {
    await renderSettingsHome();

    await act(async () => {
      fireEvent.press(screen.getByText('Conversation flow'));
    });

    await waitFor(() => expect(screen.getByText('probe:flow')).toBeTruthy());
  });

  it('navigates to Data & privacy', async () => {
    await renderSettingsHome();

    await act(async () => {
      fireEvent.press(screen.getByText('Data & privacy'));
    });

    await waitFor(() => expect(screen.getByText('probe:privacy')).toBeTruthy());
  });

  it('navigates to WhatsApp', async () => {
    await renderSettingsHome();

    await act(async () => {
      fireEvent.press(screen.getByText('WhatsApp'));
    });

    await waitFor(() => expect(screen.getByText('probe:whatsapp')).toBeTruthy());
  });
});
