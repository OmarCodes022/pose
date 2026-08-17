import { render, screen } from '@testing-library/react-native';
import type { FlowStepInfo } from '../api/conversationDetail';
import { colors } from '../theme';
import { FlowProgress } from './FlowProgress';

// The Pressable/View style props below resolve to plain objects (not
// arrays), but flatten defensively so this stays robust either way.
function flatStyle(id: string) {
  return Object.assign({}, ...[screen.getByTestId(id).props.style].flat(Infinity));
}

const STEPS: FlowStepInfo[] = [
  { key: 'greeting', required: true },
  { key: 'propose_services', required: true },
  { key: 'schedule', required: true },
  { key: 'collect_details', required: true },
];

describe('FlowProgress (flow rail)', () => {
  it('renders nothing when steps is empty', async () => {
    const { toJSON } = await render(<FlowProgress steps={[]} currentStep={null} completedSteps={[]} />);
    expect(toJSON()).toBeNull();
  });

  it('renders the bordered rail card with kicker and counter', async () => {
    await render(<FlowProgress steps={STEPS} currentStep="schedule" completedSteps={['greeting', 'propose_services']} />);

    expect(screen.getByTestId('flow-rail')).toBeTruthy();
    // Kicker resolves the flow_rail i18n key.
    expect(screen.getByTestId('flow-rail-kicker')).toBeTruthy();
    // Counter = current step's 1-based position over the total.
    expect(screen.getByTestId('flow-rail-counter').props.children).toBe('3 / 4');
  });

  it('renders every step label', async () => {
    await render(<FlowProgress steps={STEPS} currentStep="schedule" completedSteps={['greeting', 'propose_services']} />);

    expect(screen.getByText('Greeting')).toBeTruthy();
    expect(screen.getByText('Service')).toBeTruthy();
    expect(screen.getByText('Slot')).toBeTruthy();
    expect(screen.getByText('Details')).toBeTruthy();
  });

  it('marks each completed step with a checkmark node', async () => {
    await render(<FlowProgress steps={STEPS} currentStep="schedule" completedSteps={['greeting', 'propose_services']} />);

    expect(screen.getAllByText('✓')).toHaveLength(2);
    // A node exists for every step.
    for (const s of STEPS) expect(screen.getByTestId(`flow-node-${s.key}`)).toBeTruthy();
  });

  it('shows the total as the counter when no step is current (a completed flow reads 4 / 4)', async () => {
    await render(
      <FlowProgress steps={STEPS} currentStep={null} completedSteps={['greeting', 'propose_services', 'schedule', 'collect_details']} />,
    );

    expect(screen.getByTestId('flow-rail-counter').props.children).toBe('4 / 4');
    expect(screen.getAllByText('✓')).toHaveLength(4);
  });

  it('falls back to a title-cased label for an unrecognized step key', async () => {
    const steps: FlowStepInfo[] = [...STEPS, { key: 'some_custom_step', required: false }];
    await render(<FlowProgress steps={steps} currentStep="schedule" completedSteps={['greeting']} />);

    expect(screen.getByText('Some Custom Step')).toBeTruthy();
  });

  // Regression coverage for #6b: the connector between nodes used to fall
  // back to colors.s3 (an ~6%-opacity track-fill token) whenever the prior
  // node wasn't done yet, which read as almost invisible against the card.
  it('gives the connector a legible colour once contrast is at stake, and a thicker line throughout', async () => {
    await render(<FlowProgress steps={STEPS} currentStep="schedule" completedSteps={['greeting', 'propose_services']} />);

    // greeting is the first column: no connector before it.
    expect(flatStyle('flow-conn-greeting')).toEqual(expect.objectContaining({ backgroundColor: 'transparent' }));
    // Both segments after a completed step read sage, at the heavier weight.
    expect(flatStyle('flow-conn-propose_services')).toEqual(expect.objectContaining({ backgroundColor: colors.sage, height: 3 }));
    expect(flatStyle('flow-conn-schedule')).toEqual(expect.objectContaining({ backgroundColor: colors.sage, height: 3 }));
    // collect_details follows "schedule", which is only current (not done)
    // yet - the pending colour must be a legible tone, not the near-invisible
    // track fill the bug report called out.
    const pendingConn = flatStyle('flow-conn-collect_details');
    expect(pendingConn).toEqual(expect.objectContaining({ backgroundColor: colors.t3, height: 3 }));
    expect(pendingConn.backgroundColor).not.toBe(colors.s3);
  });

  // Regression coverage for #6c: the rail card had no top margin, so it sat
  // flush against whatever precedes it (the conversation header), reading as
  // a collision.
  it('keeps clear space above the rail card so it never sits flush against the header', async () => {
    await render(<FlowProgress steps={STEPS} currentStep="schedule" completedSteps={['greeting', 'propose_services']} />);

    expect(flatStyle('flow-rail').marginTop).toBe(10);
  });
});
