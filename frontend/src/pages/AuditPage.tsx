import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, qs } from '../services/api';
import { Card, DataTable, ErrorState, PageHeader, Pagination, Select, Spinner } from '../components/ui';
import { formatDate, formatTime, label } from '../lib/utils';
import type { Page } from '../types';

interface Log { id: number; action: string; entity: string; entityId: string | null; description: string | null; ipAddress: string | null; createdAt: string; user: { name: string } | null }
const ENTITIES = ['member', 'attendance', 'service', 'department', 'user', 'settings', 'report'];

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState('');
  const query = qs({ page, entity, pageSize: 30 });
  const list = useQuery({ queryKey: ['audit', query], queryFn: () => api.get<Page<Log>>(`/audit-logs${query}`), placeholderData: keepPreviousData });
  return (
    <>
      <PageHeader title="Audit Log" subtitle="A record of important actions.">
        <Select aria-label="Entity" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}>
          <option value="">Everything</option>
          {ENTITIES.map((e) => <option key={e} value={e}>{label(e)}</option>)}
        </Select>
      </PageHeader>
      <Card>
        {list.isError ? <ErrorState error={list.error} /> : !list.data ? <Spinner /> : (
          <>
            <DataTable rows={list.data.items} columns={[
              { header: 'Action', cell: (l) => <span className="font-semibold">{label(l.action)}</span> },
              { header: 'When', cell: (l) => `${formatDate(l.createdAt)}, ${formatTime(l.createdAt)}` },
              { header: 'User', cell: (l) => l.user?.name ?? '—' },
              { header: 'Entity', cell: (l) => `${l.entity}${l.entityId ? ` #${l.entityId}` : ''}` },
              { header: 'Description', cell: (l) => l.description },
              { header: 'IP', cell: (l) => l.ipAddress ?? '—' },
            ]} />
            <Pagination {...list.data} onChange={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
