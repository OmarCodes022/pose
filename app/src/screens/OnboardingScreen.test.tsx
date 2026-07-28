import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { fetchAvailability } from '../api/availability';
import { fetchFlowSteps, updateFlowStep } from '../api/flow';
import { createTenant } from '../api/onboarding';
import { fetchServices, updateService } from '../api/services';
import { fetchTenantSettings, updateTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import i18n from '../i18n';
import fr from '../i18n/fr.json';
import { OnboardingScreen } from './OnboardingScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/onboarding');
jest.mock('../api/tenant');
jest.mock('../api/services');
jest.mock('../api/availability');
jest.mock('../api/flow');
jest.mock('../api/waSession');

const mockSignOut = jest.fn();
jest.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ signOut: mockSignOut }),
}));

const TENANT = {
  business_name: 'Chez Jamal',
  languages: ['fr', 'en'],
  default_language: 'fr',
  timezone: 'Europe/Paris',
  confirmation_window_min: 45,
  approval_timeout_min: 15,
  approval_timeout_behavior: 'hold',
  overbook_ratio: 2,
  quiet_hours: null,
  ai_personality: { tone: 'warm', length: 'short', tutoiement: true, emoji: true },
  ai_globally_paused: false,
  addr_street: null,
  addr_city: null,
  addr_zip: null,
  addr_access_txt: null,
  share_address_on_confirm: true,
  address_visibility: 'private',
};

const SERVICES = [
  { service_id: 's1', name: 'Massage suédois', labels: {}, duration_min: 60, buffer_min: 15, price_min: 70, price_max: null, ai_notes: null, active: true, sort_order: 1 },
  { service_id: 's2', name: 'Massage duo', labels: {}, duration_min: 60, buffer_min: 15, price_min: 130, price_max: 160, ai_notes: null, active: false, sort_order: 2 },
];

const FLOW_STEPS = [
  { step_id: 'f1', order: 1, key: 'greeting', goal: null, instructions: {}, required: true, data_captured: [], enabled: true },
  { step_id: 'f2', order: 2, key: 'propose_services', goal: null, instructions: {}, required: true, data_captured: [], enabled: true },
  { step_id: 'f3', order: 3, key: 'schedule', goal: null, instructions: {}, required: true, data_captured: [], enabled: true },
  { step_id: 'f4', order: 4, key: 'collect_details', goal: null, instructions: {}, required: false, data_captured: [], enabled: true },
  { step_id: 'f5', order: 5, key: 'confirmation_notice', goal: null, instructions: {}, required: true, data_captured: [], enabled: true },
];

let activeQueryClient: QueryClient | undefined;

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
  (createTenant as jest.Mock).mockResolvedValue(TENANT);
  (fetchTenantSettings as jest.Mock).mockResolvedValue(TENANT);
  (updateTenantSettings as jest.Mock).mockResolvedValue(TENANT);
  (fetchServices as jest.Mock).mockResolvedValue(SERVICES);
  (updateService as jest.Mock).mockImplementation(async (_c, id) => SERVICES.find((s) => s.service_id === id));
  (fetchAvailability as jest.Mock).mockResolvedValue({
    weekly_rules: [
      { rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null },
      { rule_id: 'r2', weekday: 5, start_time: '10:00:00', end_time: '16:00:00', service_id: null },
    ],
    exceptions: [],
  });
  (fetchFlowSteps as jest.Mock).mockResolvedValue(FLOW_STEPS);
  (updateFlowStep as jest.Mock).mockImplementation(async (_c, id, input) => ({ ...FLOW_STEPS.find((s) => s.step_id === id), ...input }));
  // Step 8 (Connect WhatsApp) launches + polls the session; keep it inert.
  (requestWaSessionLink as jest.Mock).mockResolvedValue({ status: 'launching' });
  (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
    phone_number: null,
    status: 'connecting',
    last_seen_at: null,
    qr_code: null,
    pairing_code: null,
    pairing_code_created_at: null,
  });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

const Stack = createNativeStackNavigator();

function ServicesMarker() {
  return <Text>services-screen</Text>;
}
function HoursMarker() {
  return <Text>hours-screen</Text>;
}

// The wizard lives in the onboarding stack (Customize pushes the real
// Services / Hours screens); tests use marker routes for those.
async function renderOnboarding() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
  await render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Onboarding" component={OnboardingScreen} />
          <Stack.Screen name="Services" component={ServicesMarker} />
          <Stack.Screen name="Hours" component={HoursMarker} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
  return { invalidateSpy };
}

// Completes step 1 with a real name, landing on step 2 (Services).
async function completeBasics() {
  await act(async () => {
    fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
  });
  await act(async () => {
    fireEvent.press(screen.getByText('Continue'));
  });
  await waitFor(() => expect(screen.getByText('What do you offer?')).toBeTruthy());
}

// Advances from the current read-only/inline step via its primary CTA.
async function pressLooksGood() {
  await act(async () => {
    fireEvent.press(screen.getByText('Looks good'));
  });
}

describe('OnboardingScreen', () => {
  it('walks all 8 steps: basics -> services -> availability -> address -> rules -> flow -> AI -> WhatsApp -> Enter posé', async () => {
    const { invalidateSpy } = await renderOnboarding();

    // Step 1 of 8 - basics.
    expect(screen.getByText('Step 1 of 8')).toBeTruthy();
    expect(screen.getByText('Let’s set up your studio')).toBeTruthy();
    expect(screen.queryByText('‹ Back')).toBeNull(); // no Back on step 1
    await completeBasics();
    expect(createTenant).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ business_name: 'Chez Jamal', languages: ['fr'], default_language: 'fr', timezone: expect.any(String) }),
    );

    // Step 2 - services (read-only, real data).
    expect(screen.getByText('Step 2 of 8')).toBeTruthy();
    expect(screen.getByText('‹ Back')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Massage suédois')).toBeTruthy());
    await pressLooksGood();

    // Step 3 - availability (read-only, real data).
    await waitFor(() => expect(screen.getByText('When do you work?')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    await pressLooksGood();

    // Step 4 - address.
    await waitFor(() => expect(screen.getByText('Where do clients come?')).toBeTruthy());
    expect(screen.getByText('Private · after confirmation')).toBeTruthy();
    expect(screen.getByText('Public · AI shares on request')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    // Step 5 - rules.
    await waitFor(() => expect(screen.getByText('How your calendar is protected')).toBeTruthy());
    expect(screen.getByText('Buffer between visits')).toBeTruthy();
    expect(screen.getByText('Reconfirm before slot')).toBeTruthy();
    await pressLooksGood();

    // Step 6 - flow.
    await waitFor(() => expect(screen.getByText('The script your AI follows')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Greeting')).toBeTruthy());
    expect(screen.getByText('Confirmation notice')).toBeTruthy();
    await pressLooksGood();

    // Step 7 - AI & languages.
    await waitFor(() => expect(screen.getByText('How your AI sounds')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Warm')).toBeTruthy());
    // tone/length fall back to 'warm'/'short' before the tenant query
    // resolves, so those two alone don't prove the fetch settled; languages
    // has no such default (it reads '' until data arrives), so it must be
    // waited on separately instead of asserted synchronously right after.
    await waitFor(() => expect(screen.getByText('FR · EN')).toBeTruthy());
    await pressLooksGood();

    // Step 8 - connect WhatsApp; nothing flips the tenant query until here.
    await waitFor(() => expect(screen.getByText('Connect WhatsApp')).toBeTruthy());
    expect(screen.getByText('Step 8 of 8')).toBeTruthy();
    await waitFor(() => expect(requestWaSessionLink).toHaveBeenCalled());
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ['tenant'] });
    await act(async () => {
      fireEvent.press(screen.getByText('Enter posé'));
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tenant'] });
  });

  it('rejects a blank business name on Continue without calling createTenant', async () => {
    await renderOnboarding();

    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('Business name is required.')).toBeTruthy());
    expect(createTenant).not.toHaveBeenCalled();
  });

  it('provisions the editable default name when step 1 is skipped blank', async () => {
    await renderOnboarding();

    await act(async () => {
      fireEvent.press(screen.getByText('Skip for now'));
    });

    await waitFor(() =>
      expect(createTenant).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ business_name: 'My studio' })),
    );
    await waitFor(() => expect(screen.getByText('What do you offer?')).toBeTruthy());
  });

  it('keeps at least one language selected (the default) even after deselecting', async () => {
    await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
      // Try to remove the only selected language ('Français'); the picker
      // must keep it so a default language always remains.
      fireEvent.press(screen.getByText('Français'));
      fireEvent.press(screen.getByText('English'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() =>
      expect(createTenant).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ languages: ['fr', 'en'], default_language: 'fr' }),
      ),
    );
  });

  it('shows an error when creation fails and stays on the studio step', async () => {
    (createTenant as jest.Mock).mockRejectedValue(new Error('network error'));
    await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('Could not create your account. Try again.')).toBeTruthy());
    expect(screen.queryByText('What do you offer?')).toBeNull();
  });

  it('step 2 dims inactive services with an INACTIVE tag and counts active only', async () => {
    await renderOnboarding();
    await completeBasics();

    await waitFor(() => expect(screen.getByText('Massage duo')).toBeTruthy());
    expect(screen.getByText('Inactive')).toBeTruthy();
    // 1 active of 2 listed - the note counts active services only.
    expect(screen.getByText('1 active - your AI can take bookings.')).toBeTruthy();
  });

  it('step 2 shows the danger note when there are no services', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([]);
    await renderOnboarding();
    await completeBasics();

    await waitFor(() => expect(screen.getByText('No services yet - your AI stays off.')).toBeTruthy());
  });

  it('step 2 Customize hands off to the real Services screen', async () => {
    await renderOnboarding();
    await completeBasics();

    await act(async () => {
      fireEvent.press(screen.getByText('Customize'));
    });
    expect(await screen.findByText('services-screen')).toBeTruthy();
  });

  it('step 3 lists the week read-only with closed days, and Customize opens Hours', async () => {
    await renderOnboarding();
    await completeBasics();
    await pressLooksGood();

    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    expect(screen.getByText('09:00 – 18:00')).toBeTruthy();
    // Sunday (and every unruled day) reads Closed in t3.
    expect(screen.getByText('Sunday')).toBeTruthy();
    expect(screen.getAllByText('Closed').length).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.press(screen.getByText('Customize'));
    });
    expect(await screen.findByText('hours-screen')).toBeTruthy();
  });

  it('step 4 persists the four address fields and the Public choice on Continue', async () => {
    await renderOnboarding();
    await completeBasics();
    await pressLooksGood();
    await waitFor(() => expect(screen.getByText('When do you work?')).toBeTruthy());
    await pressLooksGood();

    await waitFor(() => expect(screen.getByText('Where do clients come?')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('12 rue des Lilas'), '12 rue des Lilas');
      fireEvent.changeText(screen.getByPlaceholderText('Paris'), 'Paris');
      fireEvent.changeText(screen.getByPlaceholderText('75011'), '75011');
      fireEvent.changeText(screen.getByPlaceholderText('Digicode 24B12 · 3e étage'), 'Digicode 24B12');
      fireEvent.press(screen.getByText('Public · AI shares on request'));
    });
    // The sage zone chip appears once the fields resolve to a zone (75011 ->
    // Paris 11e) - onboarding shows just the chip, no full preview card.
    await waitFor(() => expect(screen.getByText('Paris 11e')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), {
        addr_street: '12 rue des Lilas',
        addr_city: 'Paris',
        addr_zip: '75011',
        addr_access_txt: 'Digicode 24B12',
        address_visibility: 'public',
      }),
    );
    await waitFor(() => expect(screen.getByText('How your calendar is protected')).toBeTruthy());
  });

  it('step 5 reveals the segmented pickers behind Customize and persists a reconfirm pick', async () => {
    await renderOnboarding();
    await completeBasics();
    await pressLooksGood();
    await waitFor(() => expect(screen.getByText('When do you work?')).toBeTruthy());
    await pressLooksGood();
    await waitFor(() => expect(screen.getByText('Where do clients come?')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('How your calendar is protected')).toBeTruthy());
    // Reconfirm shows the tenant's real value before customizing; the
    // pickers stay hidden until Customize.
    await waitFor(() => expect(screen.getByText('45 min')).toBeTruthy());
    expect(screen.queryByTestId('rule-reconfirm-120')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('Customize'));
    });
    expect(screen.getByTestId('rule-reconfirm-120')).toBeTruthy();
    expect(screen.getByText('120 min')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByTestId('rule-reconfirm-60'));
    });
    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { confirmation_window_min: 60 }));

    // A buffer pick applies to every existing service (no tenant column).
    await act(async () => {
      fireEvent.press(screen.getByTestId('rule-buffer-30'));
    });
    await waitFor(() => expect(updateService).toHaveBeenCalledWith(expect.anything(), 's1', { buffer_min: 30 }));
    expect(updateService).toHaveBeenCalledWith(expect.anything(), 's2', { buffer_min: 30 });
  });

  it('step 6 reveals per-step toggles behind Customize and persists a toggle', async () => {
    await renderOnboarding();
    await completeBasics();
    await pressLooksGood();
    await waitFor(() => expect(screen.getByText('When do you work?')).toBeTruthy());
    await pressLooksGood();
    await waitFor(() => expect(screen.getByText('Where do clients come?')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });
    await waitFor(() => expect(screen.getByText('How your calendar is protected')).toBeTruthy());
    await pressLooksGood();

    await waitFor(() => expect(screen.getByText('The script your AI follows')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Greeting')).toBeTruthy());
    expect(screen.queryByTestId('flow-toggle-f4')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('Customize'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('flow-toggle-f4'));
    });
    await waitFor(() => expect(updateFlowStep).toHaveBeenCalledWith(expect.anything(), 'f4', { enabled: false }));
  });

  it('step 7 summarises tone, length and languages, and persists a tone pick', async () => {
    await renderOnboarding();
    await completeBasics();
    await pressLooksGood();
    await waitFor(() => expect(screen.getByText('When do you work?')).toBeTruthy());
    await pressLooksGood();
    await waitFor(() => expect(screen.getByText('Where do clients come?')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });
    await waitFor(() => expect(screen.getByText('How your calendar is protected')).toBeTruthy());
    await pressLooksGood();
    await waitFor(() => expect(screen.getByText('The script your AI follows')).toBeTruthy());
    await pressLooksGood();

    await waitFor(() => expect(screen.getByText('How your AI sounds')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Warm')).toBeTruthy());
    expect(screen.getByText('Short')).toBeTruthy();
    // tone/length fall back to 'warm'/'short' before the tenant query
    // resolves, so those alone don't prove the fetch settled; languages has
    // no such default, so it needs its own wait instead of a bare assert.
    await waitFor(() => expect(screen.getByText('FR · EN')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByText('Customize'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Direct'));
    });
    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), {
        ai_personality: { tone: 'direct', length: 'short', tutoiement: true, emoji: true },
      }),
    );
  });

  it('signs out from the skip-all ✕ before a tenant exists, and enters the app after', async () => {
    const { invalidateSpy } = await renderOnboarding();

    await act(async () => {
      fireEvent.press(screen.getByText('✕'));
    });
    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());

    await completeBasics();
    await act(async () => {
      fireEvent.press(screen.getByText('✕'));
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tenant'] });
  });

  it('Back returns to the previous step', async () => {
    await renderOnboarding();
    await completeBasics();

    await act(async () => {
      fireEvent.press(screen.getByText('‹ Back'));
    });
    expect(screen.getByText('Step 1 of 8')).toBeTruthy();
    expect(screen.getByText('Let’s set up your studio')).toBeTruthy();
  });

  it('renders the fr bundle with no English fallback when the app language is French', async () => {
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
    try {
      await renderOnboarding();
      // Step 1 in French: title, the interpolated step counter, and the
      // basics field label all come straight from fr.json.
      expect(screen.getByText(fr.onb_title)).toBeTruthy();
      expect(screen.getByText(fr.onb_step.replace('{n}', '1'))).toBeTruthy();
      expect(screen.getByText(fr.onb_continue)).toBeTruthy();
      expect(screen.queryByText('Let’s set up your studio')).toBeNull();
      expect(screen.queryByText('Step 1 of 8')).toBeNull();
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });
});
