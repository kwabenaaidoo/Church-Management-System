import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, API_BASE } from '../services/api';
import type { Department, Page, Service, Settings } from '../types';

export function useSettings() {
  const query = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/settings'), staleTime: 5 * 60_000 });
  const settings = query.data;
  return {
    churchName: settings?.churchName ?? 'Church Management',
    logoUrl: settings?.logoVersion ? `${API_BASE}/settings/logo?v=${settings.logoVersion}` : null,
  };
}

export const useDepartments = () => useQuery({ queryKey: ['departments'], queryFn: () => api.get<Department[]>('/departments') });

export const useServices = (params = '?pageSize=100', refetchInterval?: number) =>
  useQuery({ queryKey: ['services', params], queryFn: () => api.get<Page<Service>>(`/services${params}`), refetchInterval });

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });

/** Photos need the auth header, so they're fetched rather than linked. */
export const usePhoto = (memberId: number, version: number | null | undefined) =>
  useQuery({
    queryKey: ['photo', memberId, version],
    queryFn: async () => toDataUrl(await api.blob(`/members/${memberId}/photo?v=${version}`)),
    enabled: !!version,
    staleTime: Infinity,
  });

/** Mutation with the standard success/error toasts and cache invalidation. */
export function useAction<V = void, R = unknown>(
  fn: (variables: V) => Promise<R>,
  options: { success?: string; onDone?: (result: R) => void } = {},
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result) => {
      if (options.success) toast.success(options.success);
      void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'photo' });
      options.onDone?.(result);
    },
    onError: (error: Error) => toast.error(error.message),
  });
}

export function useDebounced<T>(value: T, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}
