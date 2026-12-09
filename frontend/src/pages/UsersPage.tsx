import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { useAction, useDepartments } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Badge, Button, Card, ConfirmButton, DataTable, Dialog, ErrorState, Field, Input, PageHeader, Select, Spinner } from '../components/ui';
import { formatDate, label } from '../lib/utils';
import type { Role } from '../types';

interface Row { id: number; name: string; email: string; role: Role; status: 'ACTIVE' | 'DISABLED'; departmentId: number | null; department: { name: string } | null; lastLoginAt: string | null; mustChangePassword: boolean }
const ROLES: Role[] = ['SUPER_ADMIN', 'ADMIN', 'ATTENDANCE_OFFICER', 'DEPARTMENT_LEADER', 'VIEWER'];

function UserDialog({ user, onClose, onPassword }: { user: Row | null; onClose: () => void; onPassword: (email: string, pw: string) => void }) {
  const departments = useDepartments();
  const [form, setForm] = useState({ name: user?.name ?? '', email: user?.email ?? '', role: user?.role ?? 'ATTENDANCE_OFFICER', departmentId: String(user?.departmentId ?? ''), status: user?.status ?? 'ACTIVE' });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const save = useAction(
    () => {
      const body = { ...form, departmentId: form.departmentId ? Number(form.departmentId) : null };
      return user ? api.put<unknown>(`/users/${user.id}`, body) : api.post<unknown>('/users', body);
    },
    {
      success: user ? 'User updated' : 'User created',
      onDone: (result) => {
        onClose();
        if (!user) onPassword(form.email, (result as { temporaryPassword: string }).temporaryPassword);
      },
    },
  );
  return (
    <Dialog open onClose={onClose} title={user ? 'Edit user' : 'New user'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Name" required><Input value={form.name} onChange={set('name')} required /></Field>
        <Field label="Email" required><Input type="email" value={form.email} onChange={set('email')} required /></Field>
        <Field label="Role" required>
          <Select value={form.role} onChange={set('role')}>{ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}</Select>
        </Field>
        {form.role === 'DEPARTMENT_LEADER' && (
          <Field label="Department" required>
            <Select value={form.departmentId} onChange={set('departmentId')} required>
              <option value="">Choose…</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
        )}
        {user && (
          <Field label="Account">
            <Select value={form.status} onChange={set('status')}><option value="ACTIVE">Active</option><option value="DISABLED">Disabled</option></Select>
          </Field>
        )}
        <Button type="submit" className="w-full" busy={save.isPending}>Save</Button>
      </form>
    </Dialog>
  );
}

export default function UsersPage() {
  const { user: me } = useAuth();
  const list = useQuery({ queryKey: ['users'], queryFn: () => api.get<Row[]>('/users') });
  const [editing, setEditing] = useState<Row | null | 'new'>(null);
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const reset = useAction(async (u: Row) => ({ email: u.email, ...(await api.post<{ temporaryPassword: string }>(`/users/${u.id}/reset-password`)) }), {
    onDone: (r) => setIssued({ email: r.email, password: r.temporaryPassword }),
  });

  return (
    <>
      <PageHeader title="Users" subtitle="People who can sign in to this system."><Button onClick={() => setEditing('new')}>New user</Button></PageHeader>
      <Card>
        {list.isError ? <ErrorState error={list.error} /> : !list.data ? <Spinner /> : (
          <DataTable rows={list.data} columns={[
            { header: 'User', cell: (u) => <span><span className="font-semibold">{u.name}</span><span className="block text-xs font-normal text-muted">{u.email}</span></span> },
            { header: 'Role', cell: (u) => `${label(u.role)}${u.department ? ` · ${u.department.name}` : ''}` },
            { header: 'Status', cell: (u) => <Badge value={u.status} /> },
            { header: 'Last sign-in', cell: (u) => formatDate(u.lastLoginAt) },
            { header: 'Actions', cell: (u) => (
              <span className="flex justify-end gap-1">
                <Button size="sm" variant="secondary" onClick={() => setEditing(u)}>Edit</Button>
                {u.id !== me!.id && <ConfirmButton size="sm" variant="ghost" title="Reset password?" message={`${u.email} will be signed out and given a temporary password.`} onConfirm={() => reset.mutate(u)}>Reset password</ConfirmButton>}
              </span>
            ) },
          ]} />
        )}
      </Card>
      {editing && <UserDialog user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onPassword={(email, password) => setIssued({ email, password })} />}
      <Dialog open={!!issued} onClose={() => setIssued(null)} title="Temporary password">
        <p className="text-sm">Give this to {issued?.email}. It is shown only once and must be changed at first sign-in.</p>
        <p className="mt-3 rounded-lg bg-raised p-3 text-center font-mono text-lg break-all select-all">{issued?.password}</p>
      </Dialog>
    </>
  );
}
