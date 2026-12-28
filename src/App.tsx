import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import AppShell from './components/shell/AppShell';
import { OverlaySkeleton, ReplaySkeleton } from './components/skeletons';
import { OverlayHeader } from './pages/OverlayHeader';
import DashboardPage from './pages/DashboardPage';
import FlightsPage from './pages/FlightsPage';
import SettingsPage from './pages/SettingsPage';

const FlightReplayPage = lazy(() => import('./pages/FlightReplayPage'));
const OverlayPage = lazy(() => import('./pages/OverlayPage'));

export default function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/flights" element={<FlightsPage />} />
        <Route
          path="/overlay"
          element={
            <Suspense
              fallback={
                <>
                  <OverlayHeader />
                  <OverlaySkeleton />
                </>
              }
            >
              <OverlayPage />
            </Suspense>
          }
        />
        <Route
          path="/replay/:source/:id"
          element={
            <Suspense fallback={<ReplaySkeleton />}>
              <FlightReplayPage />
            </Suspense>
          }
        />
      </Routes>
    </AppShell>
  );
}
