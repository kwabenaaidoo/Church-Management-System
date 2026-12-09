import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { api, qs } from '../services/api';
import { useDebounced, useDepartments, useServices } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Button, Card, ErrorState, Field, Input, PageHeader, Pagination, Select, Spinner } from '../components/ui';
import { AttendanceTable } from '../components/AttendanceTable';
import { ManualAttendanceDialog } from '../components/ManualAttendanceDialog';
import { formatDate } from '../lib/utils';
import type { AttendanceRow, Page } from '../types';

export default function AttendancePage() {
  const { can, user } = useAuth();
  const [manual, setManual] = useState(false);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ q: '', from: '', to: '', serviceId: '', departmentId: '', method: '' });
  const set = (key: keyof typeof filters) => (e: { target: { value: string } }) => {
    setFilters((f) => ({ ...f, [key]: e.target.value }));
    setPage(1);
  };
  const departments = useDepartments();
  const services = useServices();
  const query = useDebounced(qs({ ...filters, page }));
  const list = useQuery({ queryKey: ['attendance', query], queryFn: () => api.get<Page<AttendanceRow>>(`/attendance${query}`), placeholderData: keepPreviousData, refetchInterval: 15_000 });

  return (
    <>
      <PageHeader title="Attendance">
        {can('attendance.record') && <Button onClick={() => setManual(true)}><UserPlus className="size-4" /> Manual attendance</Button>}
      </PageHeader>
      <Card>
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
          <Field label="Search"><Input type="search" value={filters.q} onChange={set('q')} placeholder="Name or ID" /></Field>
          <Field label="From"><Input type="date" value={filters.from} onChange={set('from')} /></Field>
          <Field label="To"><Input type="date" value={filters.to} onChange={set('to')} /></Field>
          <Field label="Service">
            <Select value={filters.serviceId} onChange={set('serviceId')}>
              <option value="">All</option>
              {services.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name} · {formatDate(s.serviceDate)}</option>)}
            </Select>
          </Field>
          <Field label="Department">
            <Select value={filters.departmentId} onChange={set('departmentId')} disabled={user!.role === 'DEPARTMENT_LEADER'}>
              <option value="">{user!.role === 'DEPARTMENT_LEADER' ? 'Mine' : 'All'}</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <Field label="Method">
            <Select value={filters.method} onChange={set('method')}>
              <option value="">All</option><option value="QR">QR</option><option value="MANUAL">Manual</option><option value="ADMIN">Admin</option>
            </Select>
          </Field>
        </div>
        {list.isError ? <ErrorState error={list.error} retry={() => void list.refetch()} /> : !list.data ? <Spinner /> : (
          <>
            <AttendanceTable rows={list.data.items} />
            <Pagination {...list.data} onChange={setPage} />
          </>
        )}
      </Card>
      <ManualAttendanceDialog open={manual} onClose={() => setManual(false)} />
    </>
  );
}
