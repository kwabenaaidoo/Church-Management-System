import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { useDepartments } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Badge, Card, DataTable, Empty, PageHeader, Pagination, Spinner } from '../components/ui';
import { AttendanceTable } from '../components/AttendanceTable';
import { fullName } from '../lib/utils';
import type { AttendanceRow, Member, Page } from '../types';

export default function DepartmentDetailPage() {
  const id = Number(useParams().id);
  const { can } = useAuth();
  const departments = useDepartments();
  const [memberPage, setMemberPage] = useState(1);
  const [attendancePage, setAttendancePage] = useState(1);
  const department = departments.data?.find((d) => d.id === id);
  const members = useQuery({
    queryKey: ['members', 'department', id, memberPage],
    queryFn: () => api.get<Page<Member>>(`/members?departmentId=${id}&page=${memberPage}&sort=name&order=asc`),
    enabled: can('members.read') && !!department,
  });
  const attendance = useQuery({
    queryKey: ['attendance', 'department', id, attendancePage],
    queryFn: () => api.get<Page<AttendanceRow>>(`/attendance?departmentId=${id}&page=${attendancePage}`),
    enabled: !!department,
  });

  if (!departments.data) return <Spinner />;
  if (!department) return <Empty>Department not found.</Empty>;
  return (
    <div className="space-y-4">
      <PageHeader title={department.name} subtitle={department.description} />
      {can('members.read') && (
        <Card title="Members">
          {members.data ? (
            <>
              <DataTable rows={members.data.items} empty="No members in this department." columns={[
                { header: 'Member', cell: (m) => <Link className="font-semibold hover:underline" to={`/members/${m.id}`}>{fullName(m)}</Link> },
                { header: 'Member ID', cell: (m) => m.memberId },
                { header: 'Phone', cell: (m) => m.phone ?? '—' },
                { header: 'Status', cell: (m) => <Badge value={m.membershipStatus} /> },
              ]} />
              <Pagination {...members.data} onChange={setMemberPage} />
            </>
          ) : <Spinner />}
        </Card>
      )}
      <Card title="Attendance">
        {attendance.data ? (
          <>
            <AttendanceTable rows={attendance.data.items} />
            <Pagination {...attendance.data} onChange={setAttendancePage} />
          </>
        ) : <Spinner />}
      </Card>
    </div>
  );
}
