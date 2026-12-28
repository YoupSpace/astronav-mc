import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { summarize } from '../../replay/findings';
import ChecksBar from './ChecksBar';

describe('ChecksBar', () => {
  it('says that a good flight has no problems, with every check next to it', () => {
    render(<ChecksBar findings={summarize({ PYRO_BLOCKED_REASON: 'none', ATTITUDE: 'valid' })} />);
    expect(screen.getByText('No problems found')).toBeInTheDocument();
    expect(screen.getAllByRole('term').map(term => term.textContent)).toEqual(['Pyro', '3D attitude']);
  });

  it('explains the worst problem and marks the others', () => {
    render(<ChecksBar findings={summarize({ ATTITUDE: 'gyro_limit', PYRO_BLOCKED_REASON: 'baro_no_climb' })} />);
    expect(screen.getByText('The pyro did not fire')).toBeInTheDocument();
    expect(screen.getByText(/Check the sensor vent for dirt or flux/)).toBeInTheDocument();
    expect(screen.getByText('Gyro limit')).toHaveClass('is-warning');
    expect(screen.queryByText('No problems found')).not.toBeInTheDocument();
  });

  it('gives no verdict for a log without checks', () => {
    const { container } = render(<ChecksBar findings={summarize({ ROCKET_NAME: 'Kestrel' })} />);
    expect(container).toBeEmptyDOMElement();
  });
});
