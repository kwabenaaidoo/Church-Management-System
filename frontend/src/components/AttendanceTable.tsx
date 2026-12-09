import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useAction, useServices } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Badge, Button, DataTable, Dialog, Field, Input, Select, type Column } from './ui';
import { formatDate, formatTime, fullName, label } from '../lib/utils';
import type { AttendanceRow } from '../types';

const localInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function EditDialog({ row, mode, onClose }: { row: AttendanceRow; mode: 'correct' | 'delete'; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [serviceId, setServiceId] = useState(row.serviceId);
  const [time, setTime] = useState(localInput(row.checkInTime));
  const services = useServices();
  const save = useAction(
    () =>
      mode === 'delete'
        ? api.del(`/attendance/${row.id}`, { reason })
        : api.put(`/attendance/${row.id}`, { reason, serviceId, checkInTime: new Date(time).toISOString() }),
    { success: mode === 'delete' ? 'Attendance deleted' : 'Attendance corrected', onDone: onClose },
  );
  return (
    <Dialog open onClose={onClose} title={mode === 'delete' ? 'Delete attendance' : 'Correct attendance'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-sm text-muted">{fullName(row.member)} · {row.service.name}. This change is written to the audit log.</p>
        {mode === 'correct' && (
          <>
            <Field label="Service">
              <Select value={serviceId} onChange={(e) => setServiceId(Number(e.target.value))}>
                {services.data?.items.filter((s) => s.status !== 'CANCELLED').map((s) => (
                  <option key={s.id} value={s.id}>{s.name} · {formatDate(s.serviceDate)}</option>
                ))}
              </Select>
            </Field>
            <Field label="Check-in time">
              <Input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} required />
            </Field>
          </>
        )}
        <Field label="Reason" required>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={300} />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" variant={mode === 'delete' ? 'danger' : 'primary'} busy={save.isPending}>
            {mode === 'delete' ? 'Delete record' : 'Save correction'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function AttendanceTable({ rows, hideMember }: { rows: AttendanceRow[]; hideMember?: boolean }) {
  const { can } = useAuth();
  const [editing, setEditing] = useState<{ row: AttendanceRow; mode: 'correct' | 'delete' } | null>(null);
  const columns: Column<AttendanceRow>[] = [
    ...(hideMember ? [] : [{
      header: 'Member',
      cell: (r: AttendanceRow) => (
        <span>
          {can('members.read') ? <Link className="font-semibold hover:underline" to={`/members/${r.member.id}`}>{fullName(r.member)}</Link> : <span className="font-semibold">{fullName(r.member)}</span>}
          <span className="block text-xs font-normal text-muted">{r.member.memberId}</span>
        </span>
      ),
    }]),
    { header: 'Service', cell: (r) => r.service.name },
    { header: 'Date', cell: (r) => formatDate(r.attendanceDate) },
    { header: 'Time', cell: (r) => formatTime(r.checkInTime) },
    { header: 'Method', cell: (r) => <Badge value={r.method}>{label(r.method) === 'Qr' ? 'QR' : label(r.method)}{r.syncedOffline && ' · offline'}</Badge> },
    { header: 'Scanner', cell: (r) => r.scanner?.name ?? '—' },
    ...(can('attendance.modify') ? [{
      header: 'Actions',
      cell: (r: AttendanceRow) => (
        <span className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditing({ row: r, mode: 'correct' })}>Correct</Button>
          <Button size="sm" variant="ghost" className="text-bad" onClick={() => setEditing({ row: r, mode: 'delete' })}>Delete</Button>
        </span>
      ),
    }] : []),
  ];
  return (
    <>
      <DataTable columns={columns} rows={rows} empty="No attendance records found." />
      {editing && <EditDialog {...editing} onClose={() => setEditing(null)} />}
    </>
  );
}
