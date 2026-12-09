import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '../services/api';
import { useAction } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Badge, Button, Card, ConfirmButton, DataTable, Dialog, ErrorState, Field, Input, PageHeader, Pagination, Select, Spinner, Textarea } from '../components/ui';
import { formatDate, today } from '../lib/utils';
import type { Page, Service, ServiceStatus } from '../types';

const TYPES = ['Sunday Service', 'Wednesday Service', 'Friday Service', 'Bible Study', 'Youth Service', 'Prayer Meeting', 'Special Program', 'Conference', 'Other'];

const schema = z
  .object({
    name: z.string().trim().min(1, 'Service name is required.'), type: z.string(), description: z.string(),
    serviceDate: z.string().min(1, 'Date is required.'), startTime: z.string().min(1, 'Start time is required.'),
    endTime: z.string(), location: z.string(),
  })
  .refine((v) => !v.endTime || v.endTime > v.startTime, { path: ['endTime'], message: 'End must be after start.' });
type Values = z.infer<typeof schema>;

const body = (s: Service | Values, status: ServiceStatus) => ({
  name: s.name, type: s.type, description: s.description ?? '', serviceDate: s.serviceDate, startTime: s.startTime,
  endTime: s.endTime ?? '', location: s.location ?? '', status,
});

function ServiceDialog({ service, onClose }: { service: Service | null; onClose: () => void }) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: service
      ? (body(service, service.status) as Values)
      : { name: 'Sunday Service', type: 'Sunday Service', description: '', serviceDate: today(), startTime: '08:00', endTime: '', location: '' },
  });
  const { errors } = form.formState;
  const save = useAction(
    (v: Values) => (service ? api.put(`/services/${service.id}`, body(v, service.status)) : api.post('/services', body(v, 'SCHEDULED'))),
    { success: service ? 'Service updated' : 'Service created', onDone: onClose },
  );
  return (
    <Dialog open onClose={onClose} title={service ? 'Edit service' : 'New service'}>
      <form onSubmit={form.handleSubmit((v) => save.mutate(v))} noValidate className="grid grid-cols-2 gap-3">
        <Field label="Type" className="col-span-2">
          <Select {...form.register('type', { onChange: (e) => !form.formState.dirtyFields.name && form.setValue('name', e.target.value) })}>
            {TYPES.map((t) => <option key={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="Service name" required error={errors.name?.message} className="col-span-2"><Input {...form.register('name')} /></Field>
        <Field label="Date" required error={errors.serviceDate?.message} className="col-span-2"><Input type="date" {...form.register('serviceDate')} /></Field>
        <Field label="Start time" required error={errors.startTime?.message}><Input type="time" {...form.register('startTime')} /></Field>
        <Field label="End time" error={errors.endTime?.message}><Input type="time" {...form.register('endTime')} /></Field>
        <Field label="Location" className="col-span-2"><Input {...form.register('location')} /></Field>
        <Field label="Description" className="col-span-2"><Textarea {...form.register('description')} /></Field>
        <Button type="submit" className="col-span-2" busy={save.isPending}>Save</Button>
      </form>
    </Dialog>
  );
}

export default function ServicesPage() {
  const { can } = useAuth();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Service | null | 'new'>(null);
  const list = useQuery({ queryKey: ['services', 'page', page], queryFn: () => api.get<Page<Service>>(`/services?page=${page}`), placeholderData: keepPreviousData });
  const move = useAction(({ s, status }: { s: Service; status: ServiceStatus }) => api.put(`/services/${s.id}`, body(s, status)), { success: 'Service status updated' });
  const remove = useAction((id: number) => api.del(`/services/${id}`), { success: 'Service deleted' });

  const actions = (s: Service) => {
    const to = (status: ServiceStatus, text: string, variant: 'primary' | 'secondary' | 'danger' = 'secondary') => (
      <Button size="sm" variant={variant} onClick={() => move.mutate({ s, status })}>{text}</Button>
    );
    return (
      <span className="flex flex-wrap justify-end gap-1">
        {s.status === 'SCHEDULED' && to('ACTIVE', 'Activate', 'primary')}
        {s.status === 'ACTIVE' && to('COMPLETED', 'Complete', 'primary')}
        {s.status === 'COMPLETED' && to('ACTIVE', 'Reopen')}
        {s.status === 'CANCELLED' && to('SCHEDULED', 'Reschedule')}
        {(s.status === 'SCHEDULED' || s.status === 'ACTIVE') && (
          <ConfirmButton size="sm" variant="ghost" title="Cancel this service?" message="It will be excluded from attendance percentages." confirmText="Cancel service" onConfirm={() => move.mutate({ s, status: 'CANCELLED' })}>Cancel</ConfirmButton>
        )}
        <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>Edit</Button>
        {s.attendanceCount === 0 && (
          <ConfirmButton size="sm" variant="ghost" className="text-bad" title="Delete service?" message={`Delete "${s.name}" permanently?`} confirmText="Delete" onConfirm={() => remove.mutate(s.id)}>Delete</ConfirmButton>
        )}
      </span>
    );
  };

  return (
    <>
      <PageHeader title="Services & Events" subtitle="Activate a service to start scanning.">
        {can('services.write') && <Button onClick={() => setEditing('new')}>New service</Button>}
      </PageHeader>
      <Card>
        {list.isError ? <ErrorState error={list.error} /> : !list.data ? <Spinner /> : (
          <>
            <DataTable
              rows={list.data.items}
              empty="No services yet."
              columns={[
                { header: 'Service', cell: (s) => <span><span className="font-semibold">{s.name}</span><span className="block text-xs font-normal text-muted">{s.type}{s.location && ` · ${s.location}`}</span></span> },
                { header: 'Date', cell: (s) => formatDate(s.serviceDate) },
                { header: 'Time', cell: (s) => `${s.startTime}${s.endTime ? `–${s.endTime}` : ''}` },
                { header: 'Status', cell: (s) => <Badge value={s.status} /> },
                { header: 'Attendance', cell: (s) => s.attendanceCount },
                ...(can('services.write') ? [{ header: 'Actions', cell: actions }] : []),
              ]}
            />
            <Pagination {...list.data} onChange={setPage} />
          </>
        )}
      </Card>
      {editing && <ServiceDialog service={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
