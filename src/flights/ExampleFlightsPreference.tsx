import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, message } from '../api';
import { queryKeys, useLibrary } from '../api/queries';
import { ErrorBox } from '../components/ui';

/** The library itself holds the state, so this always agrees with what the user deleted in Flights. */
export default function ExampleFlightsPreference() {
  const queryClient = useQueryClient();
  const library = useLibrary();
  const change = useMutation({
    mutationFn: api.setExampleFlights,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.library }),
  });
  const shown = change.isPending ? change.variables : Boolean(library.data?.some(flight => flight.example));
  const error = change.error ?? library.error;
  return (
    <section className="settings-group">
      <div className="settings-group__intro">
        <h2>Example flights</h2>
      </div>
      <div className="settings-fields">
        <div className="setting-field">
          <div className="setting-field__copy">
            <div className="setting-field__label">
              <label htmlFor="example-flights">Show the example flights</label>
            </div>
            <small>Two flights by YoupSpace in your local library. Your own flights always stay.</small>
          </div>
          <div className="setting-field__control">
            <label className="setting-toggle">
              <input
                id="example-flights"
                type="checkbox"
                checked={shown}
                disabled={!library.data || change.isPending}
                onChange={event => change.mutate(event.target.checked)}
              />
              <span aria-hidden="true">{shown ? 'On' : 'Off'}</span>
            </label>
          </div>
        </div>
        {error && <ErrorBox>{message(error)}</ErrorBox>}
      </div>
    </section>
  );
}
