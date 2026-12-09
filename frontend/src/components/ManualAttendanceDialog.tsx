import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../services/api';
import { useAction, useDebounced, useServices } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Button, Dialog, Field, Input, Select, Spinner } from './ui';
import { formatDate, fullName } from '../lib/utils';

interface Found { id: number; memberId: string; firstName: string; middleName: string | null; lastName: string; department: { name: string } | null }

export function ManualAttendanceDialog({ open, onClose, defaultServiceId }: { open: boolean; onClose: () => void; defaultServiceId?: number }) {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState('');
  const term = useDebounced(q);
  const services = useServices();
  // Only administrators may record against a service that isn't active.
  const options = (services.data?.items ?? []).filter((s) => (can('attendance.modify') ? s.status !== 'CANCELLED' : s.status === 'ACTIVE'));
  const serviceId = Number(chosen || defaultServiceId || options.find((s) => s.status === 'ACTIVE')?.id || 0);

  const found = useQuery({
    queryKey: ['lookup', term],
    queryFn: () => api.get<Found[]>(`/members/lookup${qs({ q: term })}`),
    enabled: open && term.trim().length >= 2,
  });
  const mark = useAction((memberId: number) => api.post('/attendance/manual', { memberId, serviceId }), {
    success: 'Attendance recorded',
    onDone: () => setQ(''),
  });

  return (
    <Dialog open={open} onClose={onClose} title="Manual attendance">
      <div className="space-y-3">
        <Field label="Service" required>
          <Select value={serviceId || ''} onChange={(e) => setChosen(e.target.value)}>
            <option value="" disabled>{options.length ? 'Choose a service' : 'No active service'}</option>
            {options.map((s) => (
              <option key={s.id} value={s.id}>{s.name} · {formatDate(s.serviceDate)} · {s.status.toLowerCase()}</option>
            ))}
          </Select>
        </Field>
        <Field label="Find member">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, member ID or phone" />
        </Field>
        {found.isFetching && <Spinner text="Searching…" />}
        {found.data && !found.data.length && <p className="text-sm text-muted">No active member matches.</p>}
        <ul className="divide-y divide-line">
          {found.data?.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm">
                <span className="font-semibold">{fullName(m)}</span>
                <span className="block text-muted">{m.memberId}{m.department && ` · ${m.department.name}`}</span>
              </span>
              <Button size="sm" disabled={!serviceId} busy={mark.isPending && mark.variables === m.id} onClick={() => mark.mutate(m.id)}>
                Mark present
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
