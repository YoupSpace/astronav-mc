import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FlightEstimatorDialog from './FlightEstimatorDialog';

const STORAGE_KEY = 'astronav.flightEstimator.inputs';

const renderDialog = () => {
  const onApply = vi.fn();
  const onClose = vi.fn();
  const view = render(<FlightEstimatorDialog onApply={onApply} onClose={onClose} />);
  return { onApply, onClose, ...view };
};

const fill = async (user: ReturnType<typeof userEvent.setup>, label: string, value: string) => {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  await user.type(input, value);
};

const applyButton = () => screen.queryByRole('button', { name: 'Use these values' });

describe('FlightEstimatorDialog', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows no overview until both required inputs are valid', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Liftoff weight', '60');
    expect(applyButton()).toBeNull();
  });

  it('applies the four estimated values', async () => {
    const user = userEvent.setup();
    const { onApply } = renderDialog();
    await fill(user, 'Liftoff weight', '60');
    await fill(user, 'Total impulse', '10');
    await user.click(screen.getByText('More accuracy (optional)'));
    await fill(user, 'Average thrust', '6');
    await fill(user, 'Body diameter', '25');
    await user.click(applyButton()!);
    expect(onApply).toHaveBeenCalledTimes(1);
    const values = onApply.mock.calls[0]![0];
    expect(Object.keys(values).sort()).toEqual([
      'estimatedHeightM',
      'estimatedSpeedMps',
      'heightMarginM',
      'speedMarginMps',
    ]);
    expect(values.estimatedHeightM).toBeGreaterThanOrEqual(300);
    expect(values.estimatedHeightM).toBeLessThanOrEqual(450);
  });

  it('closes on cancel without applying', async () => {
    const user = userEvent.setup();
    const { onApply, onClose } = renderDialog();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('accepts comma decimals', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Liftoff weight', '60,5');
    await fill(user, 'Total impulse', '10');
    expect(applyButton()).toBeInTheDocument();
  });

  it('warns about a weak motor', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Liftoff weight', '100');
    await fill(user, 'Total impulse', '10');
    await fill(user, 'Average thrust', '4');
    expect(screen.getByText(/too weak to leave the launch rod/)).toBeInTheDocument();
  });

  it('rejects numbers that are not greater than zero', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Total impulse', '10');
    await fill(user, 'Liftoff weight', '-5');
    expect(screen.getByText('Enter a number greater than 0')).toBeInTheDocument();
    expect(applyButton()).toBeNull();
    await fill(user, 'Liftoff weight', 'abc');
    expect(screen.getByText('Enter a number greater than 0')).toBeInTheDocument();
    expect(applyButton()).toBeNull();
  });

  it('rejects propellant heavier than the rocket', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Liftoff weight', '60');
    await fill(user, 'Total impulse', '10');
    await fill(user, 'Propellant weight', '70');
    expect(screen.getByText('Must be less than the liftoff weight')).toBeInTheDocument();
    expect(applyButton()).toBeNull();
  });

  it('remembers inputs between openings', async () => {
    const user = userEvent.setup();
    const { unmount } = renderDialog();
    await fill(user, 'Liftoff weight', '60');
    await fill(user, 'Total impulse', '10');
    unmount();
    renderDialog();
    expect(screen.getByLabelText('Liftoff weight')).toHaveValue('60');
    expect(screen.getByLabelText('Total impulse')).toHaveValue('10');
  });

  it('opens with empty fields when storage is corrupt', () => {
    localStorage.setItem(STORAGE_KEY, '{bad');
    renderDialog();
    expect(screen.getByLabelText('Liftoff weight')).toHaveValue('');
  });

  it('opens when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    renderDialog();
    expect(screen.getByLabelText('Liftoff weight')).toHaveValue('');
  });

  it('hides apply when the rocket cannot lift off', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Liftoff weight', '1000');
    await fill(user, 'Total impulse', '10');
    await fill(user, 'Average thrust', '6');
    expect(screen.getByText('The motor is not strong enough to lift this rocket.')).toBeInTheDocument();
    expect(applyButton()).toBeNull();
  });

  it('rejects inputs above their limits', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Liftoff weight', '200000');
    await fill(user, 'Total impulse', '10');
    expect(screen.getByText('Enter a number up to 100000')).toBeInTheDocument();
    await fill(user, 'Liftoff weight', '60');
    await fill(user, 'Body diameter', '600');
    expect(screen.getByText('Enter a number up to 500')).toBeInTheDocument();
    expect(applyButton()).toBeNull();
  });

  it('hides apply when the estimate is beyond the flight computer limits', async () => {
    const user = userEvent.setup();
    renderDialog();
    await fill(user, 'Liftoff weight', '20');
    await fill(user, 'Total impulse', '100000');
    await fill(user, 'Average thrust', '2000');
    await fill(user, 'Propellant weight', '10');
    expect(screen.getByText(/beyond what the flight computer accepts/)).toBeInTheDocument();
    expect(applyButton()).toBeNull();
  });
});
