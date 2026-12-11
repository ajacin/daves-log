import { Routes, Route, Navigate } from 'react-router-dom';
import { Login } from './pages/Login';

import { Dashboard } from './pages/Dashboard';
import { ViewActivities } from "./pages/ViewActivities";
import { Activities } from "./pages/Activities";
import { Ideas } from "./pages/Ideas";
import { Dates } from "./pages/Dates";
import { Automations } from "./pages/Automations";
import { Invitees } from "./pages/Invitees";
import { ActivityLog } from "./pages/ActivityLog";
import { ShoppingList } from "./pages/ShoppingList";
import { More } from "./pages/More";
import { Settings } from "./pages/Settings";
import { useUser } from "./lib/context/user";
import { useSettings } from "./lib/context/settings";
import { useWorkspaces } from "./lib/context/workspaces";
import { useEffect } from "react";
import { ProtectedLayout } from "./components/ProtectedLayout";
import { UserProvider } from "./lib/context/user";
import { IdeasProvider } from "./lib/context/ideas";
import { DatesProvider } from "./lib/context/dates";
import { BabyActivitiesProvider } from "./lib/context/activities";
import { AutomationsProvider } from "./lib/context/automations";
import { InviteesProvider } from "./lib/context/invitees";
// Protected routes component
function ProtectedRoutes() {
  return (
    <ProtectedLayout>
      <Routes>
        <Route index element={<Dashboard />} />
        <Route path="ideas" element={<Ideas />} />
        <Route path="dates" element={<Dates />} />
        <Route path="activities" element={<Activities />} />
        <Route path="view-activities" element={<ViewActivities />} />
        <Route path="shopping" element={<ShoppingList />} />
        <Route path="more" element={<More />} />
        <Route path="settings" element={<Settings />} />
        <Route path="automations" element={<Automations />} />
        <Route path="invitees" element={<Invitees />} />
        <Route path="activity-log" element={<ActivityLog />} />
      </Routes>
    </ProtectedLayout>
  );
}

function App() {
  return (
    <UserProvider>
      {/* Root route component to handle authentication state */}
      <AppRoutes />
    </UserProvider>
  );
}

// Moving inside UserProvider to avoid circular dependency
function AppRoutes() {
  const { current: user } = useUser();
  const loadPreferences = useSettings((state) => state.loadPreferences);
  const loadWorkspaces = useWorkspaces((state) => state.init);

  // Task colors live in Appwrite account prefs; hydrate them once per login.
  useEffect(() => {
    if (user) loadPreferences();
  }, [user, loadPreferences]);

  // Workspace definitions live in Appwrite; hydrate/reset with the session.
  useEffect(() => {
    if (user) {
      loadWorkspaces(user);
    } else {
      useWorkspaces.getState().reset();
    }
  }, [user, loadWorkspaces]);

  return (
    <IdeasProvider>
      <DatesProvider>
        <BabyActivitiesProvider>
        <AutomationsProvider>
          <InviteesProvider>
            <Routes>
              <Route path="/" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
              <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
              <Route path="*" element={<Navigate to="/" replace />} />
              <Route path="/dashboard/*" element={<ProtectedRoutes />} />
            </Routes>
          </InviteesProvider>
        </AutomationsProvider>
        </BabyActivitiesProvider>
      </DatesProvider>
    </IdeasProvider>
  );
}

export default App;
