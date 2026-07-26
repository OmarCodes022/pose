import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createFlowStep, fetchFlowSteps, updateFlowStep, type FlowStep } from '../api/flow';
import { useApiClient } from '../api/useApiClient';
import { FlowEditorScreen } from './FlowEditorScreen';

const Stack = createNativeStackNavigator();

jest.mock('../api/useApiClient');
jest.mock('../api/flow');

let activeQueryClient: QueryClient | undefined;

function step(overrides: Partial<FlowStep> = {}): FlowStep {
  return {
    step_id: 's1',
    order: 1,
    key: 'greeting',
    goal: 'Welcome the customer',
    instructions: { fr: 'Bonjour !' },
    required: true,
    data_captured: [],
    enabled: true,
    ...overrides,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderFlowEditor() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="FlowEditor" component={FlowEditorScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('FlowEditorScreen', () => {
  it('renders steps ordered by their order field', async () => {
    (fetchFlowSteps as jest.Mock).mockResolvedValue([
      step({ step_id: 's2', key: 'schedule', order: 2 }),
      step({ step_id: 's1', key: 'greeting', order: 1 }),
    ]);

    await renderFlowEditor();

    await waitFor(() => expect(screen.getByText('Greeting')).toBeTruthy());
    const rendered = JSON.stringify(screen.toJSON());
    expect(rendered.indexOf('Greeting')).toBeLessThan(rendered.indexOf('Schedule'));
  });

  it('shows the REQUIRED / OPTIONAL tag per step', async () => {
    (fetchFlowSteps as jest.Mock).mockResolvedValue([
      step({ step_id: 's1', key: 'greeting', required: true, order: 1 }),
      step({ step_id: 's2', key: 'collect_details', required: false, order: 2 }),
    ]);

    await renderFlowEditor();

    await waitFor(() => expect(screen.getByText('Required')).toBeTruthy());
    expect(screen.getByText('Optional')).toBeTruthy();
  });

  it('shows an error state when the request fails', async () => {
    (fetchFlowSteps as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderFlowEditor();

    await waitFor(() => expect(screen.getByText('Could not load the flow.')).toBeTruthy());
  });

  it('toggling a step disabled calls updateFlowStep with enabled false', async () => {
    (fetchFlowSteps as jest.Mock).mockResolvedValue([step()]);
    (updateFlowStep as jest.Mock).mockResolvedValue({});

    await renderFlowEditor();

    await waitFor(() => expect(screen.getByTestId('step-enabled-s1')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('step-enabled-s1'));
    });

    await waitFor(() => expect(updateFlowStep).toHaveBeenCalledWith(expect.anything(), 's1', { enabled: false }));
  });

  it('revealing the + Add a step form and submitting calls createFlowStep', async () => {
    (fetchFlowSteps as jest.Mock).mockResolvedValue([]);
    (createFlowStep as jest.Mock).mockResolvedValue({});

    await renderFlowEditor();

    await waitFor(() => expect(screen.getByText('+ Add a step')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('+ Add a step'));
    });

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('step key'), 'ask_pet_type');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Goal'), 'Ask about the pet');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Add step'));
    });

    await waitFor(() =>
      expect(createFlowStep).toHaveBeenCalledWith(expect.anything(), { key: 'ask_pet_type', goal: 'Ask about the pet' }),
    );
  });

  it('shows an error message when adding a step fails', async () => {
    (fetchFlowSteps as jest.Mock).mockResolvedValue([]);
    (createFlowStep as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderFlowEditor();

    await waitFor(() => expect(screen.getByText('+ Add a step')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('+ Add a step'));
    });
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('step key'), 'ask_pet_type');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Add step'));
    });

    await waitFor(() => expect(screen.getByText('Could not add this step. Try again.')).toBeTruthy());
  });
});
