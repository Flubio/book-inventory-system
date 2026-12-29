import type { User } from '@books/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';
import { ApiError, api } from './api.ts';
import { ActivityBar, Spinner } from './components/Loading.tsx';
import { useKeyboardWedge, useLiveUpdates } from './hooks.ts';
import { BookPage } from './pages/BookPage.tsx';
import { Bulk } from './pages/Bulk.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Library } from './pages/Library.tsx';
import { Loans } from './pages/Loans.tsx';
import { Login } from './pages/Login.tsx';
import { Scan } from './pages/Scan.tsx';
import { Settings } from './pages/Settings.tsx';

const UserContext = createContext<User | null>(null);
export const useUser = () => useContext(UserContext) as User;
export const useCanWrite = () => useUser().role !== 'viewer';

export function App() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, retry: false });
  if (me.isPending)
    return (
      <p className="center">
        <Spinner label="Loading…" />
      </p>
    );
  if (me.error && !(me.error instanceof ApiError && me.error.status === 401)) {
    return (
      <p className="center">
        Cannot reach the server.{' '}
        <button type="button" onClick={() => me.refetch()}>
          Retry
        </button>
      </p>
    );
  }
  if (!me.data || me.error) return <Login />;
  return (
    <UserContext value={me.data}>
      <Shell />
    </UserContext>
  );
}

function Shell() {
  const queryClient = useQueryClient();
  useLiveUpdates();
  useKeyboardWedge();
  const user = useUser();
  const signOut = async () => {
    await api.logout();
    queryClient.clear();
    location.assign('/');
  };
  return (
    <>
      <ActivityBar />
      <header>
        <strong>📚 Book Inventory</strong>
        <nav>
          <NavLink to="/scan">Scan</NavLink>
          {user.role !== 'viewer' && <NavLink to="/bulk">Bulk</NavLink>}
          <NavLink to="/" end>
            Library
          </NavLink>
          <NavLink to="/loans">Loans</NavLink>
          <NavLink to="/stats">Stats</NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
        <button type="button" className="quiet" onClick={signOut}>
          Sign out {user.username}
        </button>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Library />} />
          <Route path="/scan" element={<Scan />} />
          {user.role !== 'viewer' && <Route path="/bulk" element={<Bulk />} />}
          <Route path="/books/new" element={<BookPage />} />
          <Route path="/books/:id" element={<BookPage />} />
          <Route path="/loans" element={<Loans />} />
          <Route path="/stats" element={<Dashboard />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
