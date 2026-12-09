import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useAction, useDepartments } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Badge, Button, ConfirmButton, Dialog, Empty, ErrorState, Field, Input, PageHeader, Spinner, Textarea } from '../components/ui';
import type { Department } from '../types';

function DepartmentDialog({ department, onClose }: { department: Department | null; onClose: () => void }) {
  const [name, setName] = useState(department?.name ?? '');
  const [description, setDescription] = useState(department?.description ?? '');
  const save = useAction(
    () => {
      const body = { name, description, status: department?.status ?? 'ACTIVE' };
      return department ? api.put(`/departments/${department.id}`, body) : api.post('/departments', body);
    },
    { success: department ? 'Department updated' : 'Department created', onDone: onClose },
  );
  return (
    <Dialog open onClose={onClose} title={department ? 'Edit department' : 'New department'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} /></Field>
        <Field label="Description"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} /></Field>
        <Button type="submit" className="w-full" busy={save.isPending}>Save</Button>
      </form>
    </Dialog>
  );
}

export default function DepartmentsPage() {
  const { can } = useAuth();
  const list = useDepartments();
  const [editing, setEditing] = useState<Department | null | 'new'>(null);
  const toggle = useAction((d: Department) => api.put(`/departments/${d.id}`, { name: d.name, description: d.description ?? '', status: d.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' }), { success: 'Department updated' });
  const remove = useAction((id: number) => api.del(`/departments/${id}`), { success: 'Department deleted' });

  return (
    <>
      <PageHeader title="Departments">{can('departments.write') && <Button onClick={() => setEditing('new')}>New department</Button>}</PageHeader>
      {list.isError ? <ErrorState error={list.error} /> : !list.data ? <Spinner /> : !list.data.length ? <Empty>No departments.</Empty> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.data.map((d) => (
            <li key={d.id} className="flex flex-col rounded-xl border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <Link to={`/departments/${d.id}`} className="font-display text-lg font-semibold hover:underline">{d.name}</Link>
                <Badge value={d.status} />
              </div>
              <p className="mt-1 flex-1 text-sm text-muted">{d.description}</p>
              <p className="mt-2 text-sm"><strong>{d.memberCount}</strong> member{d.memberCount === 1 ? '' : 's'}</p>
              {can('departments.write') && (
                <div className="mt-3 flex gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(d)}>Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => toggle.mutate(d)}>{d.status === 'ACTIVE' ? 'Disable' : 'Enable'}</Button>
                  {d.memberCount === 0 && (
                    <ConfirmButton size="sm" variant="ghost" className="text-bad" title="Delete department?" message={`Delete ${d.name}? Only possible if it has no history.`} confirmText="Delete" onConfirm={() => remove.mutate(d.id)}>Delete</ConfirmButton>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <DepartmentDialog department={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
