import { NavigationContainer, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { ScreenHeader } from './ScreenHeader';

type StackParams = { Home: undefined; Detail: undefined };
const Stack = createNativeStackNavigator<StackParams>();

function Home() {
  const navigation = useNavigation<NativeStackNavigationProp<StackParams, 'Home'>>();
  return (
    <Pressable testID="go-detail" onPress={() => navigation.navigate('Detail')}>
      <Text>probe:home</Text>
    </Pressable>
  );
}

function renderStack(detail: React.ComponentType) {
  return render(
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Detail" component={detail} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
}

describe('ScreenHeader', () => {
  it('renders the title and a trailing action slot', async () => {
    await renderStack(function Detail() {
      return <ScreenHeader title="Services" right={<Text>Save</Text>} />;
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('go-detail'));
    });

    await waitFor(() => expect(screen.getByText('Services')).toBeTruthy());
    expect(screen.getByText('Save')).toBeTruthy();
    expect(screen.getByTestId('header-back')).toBeTruthy();
  });

  it('back pops the stack by default', async () => {
    await renderStack(function Detail() {
      return <ScreenHeader title="Detail" />;
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('go-detail'));
    });
    await waitFor(() => expect(screen.getByText('Detail')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('header-back'));
    });
    await waitFor(() => expect(screen.getByText('probe:home')).toBeTruthy());
  });

  it('prefers the onBack override over navigation.goBack', async () => {
    const onBack = jest.fn();
    await renderStack(function Detail() {
      return <ScreenHeader title="Detail" onBack={onBack} />;
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('go-detail'));
    });
    await waitFor(() => expect(screen.getByTestId('header-back')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('header-back'));
    });
    await waitFor(() => expect(onBack).toHaveBeenCalled());
    expect(screen.getByText('Detail')).toBeTruthy();
  });
});
