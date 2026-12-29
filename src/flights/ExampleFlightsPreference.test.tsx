import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { api } from '../api';
import type { LibraryFlight } from '../types';
import ExampleFlightsPreference from './ExampleFlightsPreference';

vi.mock('../api', () => ({
  api: { library: vi.fn(), setExampleFlights: vi.fn() },
  message: (error: { message: string }) => error.message,
}));
const own = { flightId: 'own' } as LibraryFlight;
const example = { flightId: 'example', example: true } as LibraryFlight;
const renderPreference = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ExampleFlightsPreference />
    </QueryClientProvider>,
  );

it('removes the example flights and puts them back', async () => {
  let flights = [own, example];
  vi.mocked(api.library).mockImplementation(async () => flights);
  vi.mocked(api.setExampleFlights).mockImplementation(async shown => {
    flights = shown ? [own, example] : [own];
  });
  renderPreference();
  const toggle = screen.getByRole('checkbox', { name: /Show the example flights/ });
  await waitFor(() => expect(toggle).toBeChecked());
  await userEvent.click(toggle);
  await waitFor(() => expect(toggle).toBeEnabled());
  expect(toggle).not.toBeChecked();
  await userEvent.click(toggle);
  await waitFor(() => expect(toggle).toBeEnabled());
  expect(toggle).toBeChecked();
});

it('goes back and says why when the change failed', async () => {
  vi.mocked(api.library).mockResolvedValue([own, example]);
  vi.mocked(api.setExampleFlights).mockRejectedValue({ message: 'Folder is locked' });
  renderPreference();
  const toggle = screen.getByRole('checkbox', { name: /Show the example flights/ });
  await waitFor(() => expect(toggle).toBeChecked());
  await userEvent.click(toggle);
  expect(await screen.findByRole('alert')).toHaveTextContent('Folder is locked');
  expect(toggle).toBeChecked();
});
