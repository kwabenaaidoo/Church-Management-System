import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { api, qs } from '../services/api';
import { useDepartments, useServices } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Button, Card, DataTable, ErrorState, Field, Input, PageHeader, Select, Spinner } from '../components/ui';
import { formatDate, today } from '../lib/utils';

interface Report { title: string; subtitle: string; summary: [string, string | number][]; columns: string[]; rows: (string | number)[][]; totalRows: number }

export default function ReportsPage() {
  const { user } = useAuth();
  const departments = useDepartments();
  const services = useServices();
  const [type, setType] = useState('attendance');
  const [f, setF] = useState({ period: 'monthly', date: today(), from: '', to: '', departmentId: '', serviceId: '' });
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [key]: e.target.value }));
  const params = { ...f, ...(f.period === 'custom' ? { date: '' } : { from: '', to: '' }), serviceId: type === 'attendance' ? f.serviceId : '' };
  const ready = f.period !== 'custom' || (!!f.from && !!f.to && f.from <= f.to);
  const report = useQuery({
    queryKey: ['report', type, params],
    queryFn: () => api.get<Report>(`/reports/${type}${qs(params)}`),
    enabled: ready,
  });
  const [exporting, setExporting] = useState('');
  const download = async (format: string) => {
    setExporting(format);
    try {
      await api.download(`/reports/${type}${qs({ ...params, format })}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExporting('');
    }
  };

  return (
    <>
      <PageHeader title="Reports">
        {(['csv', 'xlsx', 'pdf'] as const).map((format) => (
          <Button key={format} variant="secondary" size="sm" disabled={!ready} busy={exporting === format} onClick={() => void download(format)}>
            <Download className="size-4" /> {format === 'xlsx' ? 'Excel' : format.toUpperCase()}
          </Button>
        ))}
      </PageHeader>
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Field label="Report">
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="attendance">Attendance</option><option value="members">Members</option><option value="departments">Departments</option>
            </Select>
          </Field>
          <Field label="Period">
            <Select value={f.period} onChange={set('period')}>
              <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option><option value="custom">Custom range</option>
            </Select>
          </Field>
          {f.period === 'custom' ? (
            <>
              <Field label="From"><Input type="date" value={f.from} onChange={set('from')} /></Field>
              <Field label="To"><Input type="date" value={f.to} onChange={set('to')} /></Field>
            </>
          ) : <Field label="Date in period"><Input type="date" value={f.date} onChange={set('date')} /></Field>}
          <Field label="Department">
            <Select value={f.departmentId} onChange={set('departmentId')} disabled={user!.role === 'DEPARTMENT_LEADER'}>
              <option value="">{user!.role === 'DEPARTMENT_LEADER' ? 'Mine' : 'All'}</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          {type === 'attendance' && (
            <Field label="Service">
              <Select value={f.serviceId} onChange={set('serviceId')}>
                <option value="">All</option>
                {services.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name} · {formatDate(s.serviceDate)}</option>)}
              </Select>
            </Field>
          )}
        </div>
      </Card>
      {!ready ? <p className="text-sm text-muted">Choose a start and end date.</p>
        : report.isError ? <ErrorState error={report.error} />
        : !report.data ? <Spinner />
        : (
          <Card title={report.data.title} action={<span className="text-xs text-muted">{report.data.subtitle}</span>}>
            <dl className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
              {report.data.summary.map(([k, v]) => (
                <div key={k} className="rounded-lg bg-raised p-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>
              ))}
            </dl>
            <DataTable<{ id: number; cells: (string | number)[] }>
              rows={report.data.rows.map((cells, id) => ({ id, cells }))}
              columns={report.data.columns.map((header, i) => ({ header, cell: (r) => r.cells[i] || '—' }))}
              empty="No records in this period."
            />
            {report.data.totalRows > report.data.rows.length && (
              <p className="mt-3 text-xs text-muted">Previewing {report.data.rows.length} of {report.data.totalRows} rows. Export for the full list.</p>
            )}
          </Card>
        )}
    </>
  );
}
