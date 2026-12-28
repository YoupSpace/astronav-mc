import { AlertTriangle } from 'lucide-react';
import { Button } from '../components/ui';
import { useModalDialog } from '../components/ui/useModalDialog';
import { toDisplay, unitLabel, type UnitSystem } from '../units/units';
import { formatValue } from '../utils/format';
import { MIN_PYRO_FIRE_HEIGHT_M, roundTenth } from './fields';

export default function PyroMinimumDialog({
  entered,
  system,
  onClose,
}: {
  entered: number;
  system: UnitSystem;
  onClose: () => void;
}) {
  const unit = unitLabel('length', system);
  const minimum =
    system === 'metric' ? '5 m' : `5 m (${roundTenth(toDisplay('length', MIN_PYRO_FIRE_HEIGHT_M, system))} ft)`;
  const ref = useModalDialog();
  return (
    <dialog
      ref={ref}
      className="firmware-dialog firmware-dialog--critical"
      role="alertdialog"
      aria-labelledby="pyro-minimum-title"
      aria-describedby="pyro-minimum-text"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="firmware-dialog__body">
        <div className="about-dialog__mark" aria-hidden="true">
          <AlertTriangle size={28} />
        </div>
        <h2 id="pyro-minimum-title">Minimum pyro height is {minimum}</h2>
        <p id="pyro-minimum-text">
          You entered {formatValue(entered, unit, 2)}. Below {minimum} the pyro could fire close to the people handling
          the rocket, so this value is not allowed. It has been set back to <strong>{minimum}</strong>.
        </p>
        <p className="firmware-dialog__error">
          You can set it higher, never lower. The Nano firmware enforces the same limit.
        </p>
        <div className="actions">
          <Button autoFocus onClick={onClose}>
            OK, keep {minimum}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
