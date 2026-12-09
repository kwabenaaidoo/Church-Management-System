import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, refreshSession, setSessionExpiredHandler, setToken } from '../services/api';
import type { User } from '../types';

interface Auth {
  user: User | null;
  loading: boolean;
  unreachable: boolean;
  can: (permission: string) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  retry: () => void;
}
const Context = createContext<Auth>(null!);
export const useAuth = () => useContext(Context);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState(false);
  const client = useQueryClient();

  const clear = useCallback(() => {
    setToken(null);
    setUser(null);
    client.clear(); // never leave one user's data cached for the next
  }, [client]);

  const restore = useCallback(() => {
    setLoading(true);
    setUnreachable(false);
    refreshSession()
      .then(setUser)
      .catch((e) => setUnreachable(e instanceof ApiError && e.code === 'NETWORK'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(clear);
    restore();
  }, [clear, restore]);

  const value = useMemo<Auth>(() => {
    const accept = (data: { accessToken: string; user: User }) => {
      setToken(data.accessToken);
      setUser(data.user);
    };
    return {
      user,
      loading,
      unreachable,
      retry: restore,
      can: (p) => !!user?.permissions.includes(p),
      login: async (email, password) => accept(await api.post('/auth/login', { email, password })),
      changePassword: async (currentPassword, newPassword) =>
        accept(await api.post('/auth/change-password', { currentPassword, newPassword })),
      logout: async () => {
        await api.post('/auth/logout').catch(() => {});
        clear();
      },
    };
  }, [user, loading, unreachable, restore, clear]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
