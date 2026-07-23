import { render, screen } from '@testing-library/react-native';
import type { FlowStepInfo } from '../api/conversationDetail';
import { FlowProgress } from './FlowProgress';

const STEPS: FlowStepInfo[] = [
  { key: 'greeting', required: true },
  { key: 'propose_services', required: true },
  { key: 'schedule', required: true },
  { key: 'collect_details', required: true },
];

describe('FlowProgress', () => {
  it('renders nothing when steps is empty', async () => {
    const { toJSON } = await render(<FlowProgress steps={[]} currentStep={null} completedSteps={[]} />);
    expect(toJSON()).toBeNull();
  });

  it('renders all step labels when given a full steps list', async () => {
    await render(<FlowProgress steps={STEPS} currentStep="schedule" completedSteps={['greeting', 'propose_services']} />);

    expect(screen.getByText('Greeting')).toBeTruthy();
    expect(screen.getByText('Service')).toBeTruthy();
    expect(screen.getByText('Slot')).toBeTruthy();
    expect(screen.getByText('Details')).toBeTruthy();
  });

  it('marks completed steps with a checkmark', async () => {
    await render(<FlowProgress steps={STEPS} currentStep="schedule" completedSteps={['greeting', 'propose_services']} />);

    expect(screen.getAllByText('✓')).toHaveLength(2);
  });

  it('marks the current step distinctly with the bullet, and pending steps with a ring', async () => {
    await render(<FlowProgress steps={STEPS} currentStep="schedule" completedSteps={['greeting', 'propose_services']} />);

    expect(screen.getByText('•')).toBeTruthy();
    expect(screen.getByText('○')).toBeTruthy();
  });

  it('falls back to a title-cased label for an unrecognized step key', async () => {
    const steps: FlowStepInfo[] = [...STEPS, { key: 'some_custom_step', required: false }];
    await render(<FlowProgress steps={steps} currentStep="schedule" completedSteps={['greeting']} />);

    expect(screen.getByText('Some Custom Step')).toBeTruthy();
  });
});
