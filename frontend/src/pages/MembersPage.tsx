import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { SlidersHorizontal, UserPlus } from 'lucide-react';
import { api, qs } from '../services/api';
import { useDebounced, useDepartments } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Avatar, Badge, Button, buttonClass, Card, DataTable, ErrorState, Field, Input, PageHeader, Pagination, Select, Spinner } from '../components/ui';
import { formatDate, fullName, label } from '../lib/utils';
import type { Member, Page } from '../types';

export default function MembersPage() {
  const { can } = useAuth();
  const departments = useDepartments();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [showFilters, setShowFilters] = useState(false);
  const term = useDebounced(q);
  const get = (k: string) => params.get(k) ?? '';
  const set = (key: string, value: string) =>
    setParams((p) => {
      if (value) p.set(key, value);
      else p.delete(key);
      if (key !== 'page') p.delete('page');
      return p;
    }, { replace: true });

  const query = qs({
    q: term, page: get('page') || 1, sort: get('sort') || 'createdAt', order: get('order') || 'desc',
    gender: get('gender'), departmentId: get('departmentId'), membershipStatus: get('membershipStatus'),
    baptismStatus: get('baptismStatus'), isWorker: get('isWorker'), joinedFrom: get('joinedFrom'), joinedTo: get('joinedTo'), archived: get('archived'),
  });
  const members = useQuery({ queryKey: ['members', query], queryFn: () => api.get<Page<Member>>(`/members${query}`), placeholderData: keepPreviousData });

  const filter = (name: string, key: string, options: [string, string][]) => (
    <Field label={name}>
      <Select value={get(key)} onChange={(e) => set(key, e.target.value)}>
        <option value="">Any</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </Select>
    </Field>
  );
  const values = (list: string[]): [string, string][] => list.map((v) => [v, label(v)]);

  return (
    <>
      <PageHeader title="Members">
        {can('members.write') && <Link to="/members/new" className={buttonClass()}><UserPlus className="size-4" /> Register member</Link>}
      </PageHeader>
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <Input className="min-w-48 flex-1" type="search" aria-label="Search members" placeholder="Search name, ID, phone, email or department" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select className="w-auto" aria-label="Sort" value={`${get('sort') || 'createdAt'}:${get('order') || 'desc'}`}
            onChange={(e) => { const [sort, order] = e.target.value.split(':'); setParams((p) => { p.set('sort', sort); p.set('order', order); p.delete('page'); return p; }); }}>
            <option value="createdAt:desc">Newest first</option>
            <option value="name:asc">Name A–Z</option>
            <option value="name:desc">Name Z–A</option>
            <option value="memberId:asc">Member ID</option>
            <option value="dateJoined:desc">Recently joined</option>
          </Select>
          <Button variant="secondary" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}><SlidersHorizontal className="size-4" /> Filters</Button>
        </div>
        {showFilters && (
          <div className="mb-4 grid grid-cols-2 gap-3 rounded-lg bg-raised p-3 lg:grid-cols-4">
            {filter('Gender', 'gender', values(['MALE', 'FEMALE']))}
            {filter('Department', 'departmentId', (departments.data ?? []).map((d) => [String(d.id), d.name]))}
            {filter('Membership status', 'membershipStatus', values(['ACTIVE', 'INACTIVE', 'TRANSFERRED', 'DECEASED']))}
            {filter('Baptism status', 'baptismStatus', values(['BAPTIZED', 'NOT_BAPTIZED', 'UNKNOWN']))}
            {filter('Worker status', 'isWorker', [['true', 'Worker'], ['false', 'Not a worker']])}
            <Field label="Joined from"><Input type="date" value={get('joinedFrom')} onChange={(e) => set('joinedFrom', e.target.value)} /></Field>
            <Field label="Joined to"><Input type="date" value={get('joinedTo')} onChange={(e) => set('joinedTo', e.target.value)} /></Field>
            {filter('Archived', 'archived', [['true', 'Show archived only']])}
          </div>
        )}
        {members.isError ? <ErrorState error={members.error} retry={() => void members.refetch()} /> : !members.data ? <Spinner /> : (
          <>
            <DataTable
              rows={members.data.items}
              empty="No members match."
              columns={[
                { header: 'Member', cell: (m) => (
                  <Link to={`/members/${m.id}`} className="flex items-center gap-3 hover:underline">
                    <Avatar id={m.id} name={fullName(m)} version={m.photoVersion} />
                    <span><span className="font-semibold">{fullName(m)}</span><span className="block text-xs font-normal text-muted">{m.memberId}</span></span>
                  </Link>
                ) },
                { header: 'Department', cell: (m) => m.department?.name ?? '—' },
                { header: 'Phone', cell: (m) => m.phone ?? '—' },
                { header: 'Joined', cell: (m) => formatDate(m.dateJoined) },
                { header: 'Status', cell: (m) => <Badge value={m.deletedAt ? 'CANCELLED' : m.membershipStatus}>{m.deletedAt ? 'Archived' : undefined}</Badge> },
                { header: 'QR', cell: (m) => (m.qrActive ? <Badge value="ACTIVE">Issued</Badge> : <span className="text-muted">None</span>) },
              ]}
            />
            <Pagination {...members.data} onChange={(p) => set('page', String(p))} />
          </>
        )}
      </Card>
    </>
  );
}
