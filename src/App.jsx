import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { AuthGate, ChangePasswordPage, LoginPage } from './pages/AuthPages';
import AnalysisPage from './pages/AnalysisPage';
import PipelinePage from './pages/PipelinePage';
import SearchPage from './pages/SearchPage';
import StartPage from './pages/StartPage';
import TeamPage from './pages/TeamPage';
import TrashPage from './pages/TrashPage';
import { SessionProvider, ToastProvider, useSession } from './session';

function Shell({ children }) {
  const { profile } = useSession();
  if (profile?.must_change_password) return <Navigate to="/zmien-haslo" replace />;
  return <Layout>{children}</Layout>;
}

export default function App() {
  return (
    <SessionProvider>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/logowanie" element={<LoginPage />} />
            <Route path="/zmien-haslo" element={<AuthGate><ChangePasswordPage /></AuthGate>} />
            <Route path="/" element={<AuthGate><Shell><StartPage /></Shell></AuthGate>} />
            <Route path="/analiza" element={<AuthGate><Shell><AnalysisPage /></Shell></AuthGate>} />
            <Route path="/pipeline" element={<AuthGate><Shell><PipelinePage /></Shell></AuthGate>} />
            <Route path="/wyszukiwanie" element={<AuthGate><Shell><SearchPage /></Shell></AuthGate>} />
            <Route path="/kosz" element={<AuthGate><Shell><TrashPage /></Shell></AuthGate>} />
            <Route path="/zespol" element={<AuthGate><Shell><TeamPage /></Shell></AuthGate>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </SessionProvider>
  );
}
