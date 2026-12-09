import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, qs } from '../services/api';
import { useDepartments, useServices } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Button, Card, Empty, ErrorState, Input, PageHeader, Select, Spinner } from '../components/ui';
import { formatDate, label } from '../lib/utils';

interface Stats {
  totalMembers: number; activeMembers: number; inactiveMembers: number; totalDepartments: number; todayAttendance: number;
  currentService: { name: string; attendance: number } | null; averageAttendance: number; newMembers: number;
  maleMembers: number; femaleMembers: number;
}
type Point = { date: string; count: number };
interface Charts {
  last7: Point[]; last30: Point[]; monthly: { month: string; count: number }[];
  byDepartment: { name: string; count: number }[]; growth: { month: string; total: number; added: number }[];
}

const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortMonth = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const axis = { tick: { fill: 'var(--muted)', fontSize: 11 }, tickLine: false, axisLine: { stroke: 'var(--line)' } };
const tooltip = { contentStyle: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--text)' }, cursor: { fill: 'var(--raised)' } };

function Chart({ title, data, x, y, format, line }: { title: string; data: object[]; x: string; y: string; format?: (v: string) => string; line?: boolean }) {
  const values = data.map((d) => (d as Record<string, number>)[y]);
  const common = [
    <CartesianGrid key="g" stroke="var(--line)" vertical={false} />,
    <XAxis key="x" dataKey={x} tickFormatter={format} minTickGap={12} {...axis} />,
    <YAxis key="y" allowDecimals={false} width={36} {...axis} />,
    <Tooltip key="t" labelFormatter={(v) => (format ? format(String(v)) : v)} {...tooltip} />,
  ];
  let body: ReactNode = <Empty>No data for these filters.</Empty>;
  if (values.some((v) => v > 0)) {
    body = (
      <ResponsiveContainer width="100%" height={220}>
        {line ? (
          <LineChart data={data}>{common}<Line dataKey={y} name={label(y)} stroke="var(--chart)" strokeWidth={2} dot={{ r: 3 }} /></LineChart>
        ) : (
          <BarChart data={data}>{common}<Bar dataKey={y} name={label(y)} fill="var(--chart)" radius={[4, 4, 0, 0]} maxBarSize={36} /></BarChart>
        )}
      </ResponsiveContainer>
    );
  }
  return <Card title={title}>{body}</Card>;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [filters, setFilters] = useState({ date: '', serviceId: '', departmentId: '', memberStatus: '' });
  const set = (key: keyof typeof filters) => (e: { target: { value: string } }) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const departments = useDepartments();
  const services = useServices();
  const query = qs(filters);
  const live = { refetchInterval: 10_000, placeholderData: keepPreviousData };
  const stats = useQuery({ queryKey: ['stats', query], queryFn: () => api.get<Stats>(`/dashboard/statistics${query}`), ...live });
  const charts = useQuery({ queryKey: ['charts', query], queryFn: () => api.get<Charts>(`/dashboard/attendance${query}`), ...live });

  const s = stats.data;
  const tiles: [string, number | undefined, string?][] = s ? [
    ['Total members', s.totalMembers], ['Active members', s.activeMembers], ['Inactive members', s.inactiveMembers],
    ['Departments', s.totalDepartments], [filters.date ? `Attendance ${formatDate(filters.date)}` : 'Today’s attendance', s.todayAttendance],
    ['Current service', s.currentService?.attendance ?? 0, s.currentService?.name ?? 'No active service'],
    ['Average attendance', s.averageAttendance, 'per service, last 90 days'], ['New members', s.newMembers, 'last 30 days'],
    ['Male members', s.maleMembers], ['Female members', s.femaleMembers],
  ] : [];

  return (
    <>
      <PageHeader title="Dashboard" subtitle={`Welcome, ${user!.name}`} />
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-5">
        <Input type="date" aria-label="Date" value={filters.date} onChange={set('date')} />
        <Select aria-label="Service" value={filters.serviceId} onChange={set('serviceId')}>
          <option value="">All services</option>
          {services.data?.items.map((v) => <option key={v.id} value={v.id}>{v.name} · {formatDate(v.serviceDate)}</option>)}
        </Select>
        <Select aria-label="Department" value={filters.departmentId} onChange={set('departmentId')} disabled={user!.role === 'DEPARTMENT_LEADER'}>
          <option value="">{user!.role === 'DEPARTMENT_LEADER' ? 'My department' : 'All departments'}</option>
          {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        <Select aria-label="Member status" value={filters.memberStatus} onChange={set('memberStatus')}>
          <option value="">Any member status</option>
          {['ACTIVE', 'INACTIVE', 'TRANSFERRED', 'DECEASED'].map((v) => <option key={v} value={v}>{label(v)}</option>)}
        </Select>
        <Button variant="ghost" onClick={() => setFilters({ date: '', serviceId: '', departmentId: '', memberStatus: '' })}>Clear filters</Button>
      </div>

      {stats.isError ? <ErrorState error={stats.error} retry={() => void stats.refetch()} /> : !s ? <Spinner /> : (
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {tiles.map(([name, value, hint]) => (
            <div key={name} className="rounded-xl border border-line bg-surface p-4">
              <dt className="text-sm text-muted">{name}</dt>
              <dd className="font-display text-3xl font-semibold">{value?.toLocaleString()}</dd>
              {hint && <dd className="truncate text-xs text-muted">{hint}</dd>}
            </div>
          ))}
        </dl>
      )}

      {charts.data && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Chart title="Attendance, last 7 days" data={charts.data.last7} x="date" y="count" format={shortDay} />
          <Chart title="Attendance, last 30 days" data={charts.data.last30} x="date" y="count" format={shortDay} />
          <Chart title="Monthly attendance" data={charts.data.monthly} x="month" y="count" format={shortMonth} />
          <Chart title="By department, last 30 days" data={charts.data.byDepartment} x="name" y="count" />
          <Chart title="Member growth" data={charts.data.growth} x="month" y="total" format={shortMonth} line />
          <Chart title="New members by month" data={charts.data.growth} x="month" y="added" format={shortMonth} />
        </div>
      )}
    </>
  );
}
