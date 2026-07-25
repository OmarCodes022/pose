import { fireEvent, render } from '@testing-library/react-native';
import { SegmentedControl } from './SegmentedControl';

const OPTS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
] as const;

describe('SegmentedControl', () => {
  it('renders every option label', async () => {
    const view = await render(<SegmentedControl options={OPTS} value="a" onChange={() => {}} />);
    expect(view.getByText('Alpha')).toBeTruthy();
    expect(view.getByText('Beta')).toBeTruthy();
  });

  it('calls onChange with the pressed value', async () => {
    const onChange = jest.fn();
    const view = await render(<SegmentedControl options={OPTS} value="a" onChange={onChange} testIDPrefix="seg" />);
    fireEvent.press(view.getByTestId('seg-b'));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('supports the track variant', async () => {
    const onChange = jest.fn();
    const view = await render(<SegmentedControl variant="track" options={OPTS} value="b" onChange={onChange} testIDPrefix="seg" />);
    fireEvent.press(view.getByTestId('seg-a'));
    expect(onChange).toHaveBeenCalledWith('a');
  });
});
