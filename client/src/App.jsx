import { Navigate, Route, Routes } from 'react-router-dom';

import LandingPage from './pages/LandingPage';
import HostPage from './pages/HostPage';
import RemotePage from './pages/RemotePage';
import AdminPage from './pages/AdminPage';
import NotFoundPage from './pages/NotFoundPage';

/**
 * Phase 1 routing is intentionally thin: the three real surfaces exist and
 * render honest "Phase N" placeholders instead of dead links.
 *
 *   /                → create or join a room
 *   /host/:roomCode  → TV stage screen (QR + player host)
 *   /remote/:roomCode→ phone controller
 */
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/host" element={<Navigate to="/" replace />} />
      <Route path="/host/:roomCode" element={<HostPage />} />
      <Route path="/remote" element={<Navigate to="/" replace />} />
      <Route path="/remote/:roomCode" element={<RemotePage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
