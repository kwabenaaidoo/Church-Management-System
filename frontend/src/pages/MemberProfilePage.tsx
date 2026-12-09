import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer, QrCode, RefreshCw, Ban } from 'lucide-react';
import { api, saveBlob } from '../services/api';
import { useAction, usePhoto, useSettings } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Avatar, Badge, Button, buttonClass, Card, ConfirmButton, ErrorState, Pagination, Spinner } from '../components/ui';
import { AttendanceTable } from '../components/AttendanceTable';
import { drawMemberCard, printImage } from '../lib/memberCard';
import { formatDate, formatTime, fullName, label } from '../lib/utils';
import type { AttendanceRow, Member, Page, QrInfo } from '../types';

const Details = ({ title, items }: { title: string; items: [string, string | null | undefined][] }) => {
  // Fields the server withheld for this role are undefined and simply not listed.
  const shown = items.filter(([, v]) => v !== undefined);
  if (!shown.length) return null;
  return (
    <Card title={title}>
      <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        {shown.map(([k, v]) => (
          <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="text-sm break-words">{v || '—'}</dd></div>
        ))}
      </dl>
    </Card>
  );
};

function QrSection({ member }: { member: Member }) {
  const { churchName, logoUrl } = useSettings();
  const photo = usePhoto(member.id, member.photoVersion);
  const qr = useQuery({ queryKey: ['qr', member.id], queryFn: () => api.get<QrInfo>(`/members/${member.id}/qr`) });
  const [image, setImage] = useState<string>();

  const generate = useAction(() => api.post(`/members/${member.id}/qr`), { success: 'QR code generated' });
  const regenerate = useAction(() => api.post(`/members/${member.id}/qr/regenerate`), { success: 'New QR code generated. The old card no longer works.' });
  const revoke = useAction(() => api.post(`/members/${member.id}/qr/revoke`), { success: 'QR code revoked' });

  const payload = qr.data?.payload;
  const photoReady = !member.photoVersion || !!photo.data;
  useEffect(() => {
    if (!payload || !photoReady) return setImage(undefined);
    let live = true;
    void drawMemberCard({
      churchName, logo: logoUrl, photo: photo.data ?? null, name: fullName(member),
      memberId: member.memberId, department: member.department?.name ?? null, payload,
    }).then((url) => live && setImage(url));
    return () => { live = false; };
  }, [payload, photoReady, photo.data, churchName, logoUrl, member]);

  const eligible = member.membershipStatus === 'ACTIVE' && !member.deletedAt;
  return (
    <Card title="QR attendance card">
      {qr.isError ? (
        <div className="space-y-3">
          <ErrorState error={qr.error} />
          <Button onClick={() => regenerate.mutate()}>Regenerate QR Code</Button>
        </div>
      ) : !qr.data ? <Spinner /> : qr.data.status === 'ACTIVE' ? (
        <div className="space-y-3">
          {image ? <img src={image} alt={`Attendance card for ${fullName(member)}`} className="mx-auto w-full max-w-xs rounded-lg shadow" /> : <Spinner text="Drawing card…" />}
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={!image} onClick={async () => saveBlob(await (await fetch(image!)).blob(), `${member.memberId}-card.png`)}><Download className="size-4" /> Download QR Card</Button>
            <Button variant="secondary" disabled={!image} onClick={() => printImage(image!)}><Printer className="size-4" /> Print QR Card</Button>
            <ConfirmButton variant="secondary" title="Regenerate QR code?" message="The card already printed will stop working immediately." confirmText="Regenerate" onConfirm={() => regenerate.mutate()} disabled={!eligible}>
              <RefreshCw className="size-4" /> Regenerate QR Code
            </ConfirmButton>
            <ConfirmButton variant="danger" title="Disable QR code?" message="This card will no longer record attendance." confirmText="Disable" onConfirm={() => revoke.mutate()}>
              <Ban className="size-4" /> Disable QR Code
            </ConfirmButton>
          </div>
        </div>
      ) : (
        <div className="space-y-3 text-center">
          <QrCode className="mx-auto size-12 text-muted" aria-hidden />
          <p className="text-sm text-muted">{qr.data.status === 'REVOKED' ? 'The QR code is disabled.' : 'No QR code yet.'}</p>
          <Button disabled={!eligible} busy={generate.isPending} onClick={() => generate.mutate()}>Generate QR Code</Button>
          {!eligible && <p className="text-xs text-warn">Only active members can be issued a code.</p>}
        </div>
      )}
    </Card>
  );
}

export default function MemberProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const [page, setPage] = useState(1);
  const member = useQuery({ queryKey: ['member', id], queryFn: () => api.get<Member>(`/members/${id}`) });
  const stats = useQuery({
    queryKey: ['member-stats', id],
    queryFn: () => api.get<{ total: number; thisMonth: number; thisYear: number; percentage: number | null; last: { at: string; service: string } | null }>(`/members/${id}/stats`),
  });
  const history = useQuery({ queryKey: ['member-attendance', id, page], queryFn: () => api.get<Page<AttendanceRow>>(`/attendance/member/${id}?page=${page}&pageSize=10`) });
  const status = useAction((active: boolean) => api.post(`/members/${id}/${active ? 'activate' : 'deactivate'}`), { success: 'Member updated' });
  const archive = useAction(() => api.del(`/members/${id}`), { success: 'Member archived', onDone: () => navigate('/members') });
  const restore = useAction(() => api.post(`/members/${id}/restore`), { success: 'Member restored' });

  if (member.isError) return <ErrorState error={member.error} />;
  const m = member.data;
  if (!m) return <Spinner />;
  const s = stats.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar id={m.id} name={fullName(m)} version={m.photoVersion} className="size-20 text-2xl" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold sm:text-3xl">{fullName(m)}</h1>
          <p className="text-sm text-muted">Member ID: <strong className="text-text">{m.memberId}</strong> · Department: {m.department?.name ?? '—'}</p>
          <Badge value={m.deletedAt ? 'CANCELLED' : m.membershipStatus}>{m.deletedAt ? 'Archived' : undefined}</Badge>
        </div>
        {can('members.write') && (
          <div className="flex flex-wrap gap-2">
            {m.deletedAt ? <Button onClick={() => restore.mutate()}>Restore</Button> : (
              <>
                <Link to={`/members/${m.id}/edit`} className={buttonClass()}>Edit</Link>
                {m.membershipStatus === 'ACTIVE' ? (
                  <ConfirmButton variant="secondary" title="Deactivate member?" message="Deactivated members cannot check in." confirmText="Deactivate" onConfirm={() => status.mutate(false)}>Deactivate</ConfirmButton>
                ) : <Button variant="secondary" onClick={() => status.mutate(true)}>Activate</Button>}
                <ConfirmButton variant="danger" title="Archive member?" message="The member is hidden and their QR code revoked. Attendance history is kept, and you can restore them later." confirmText="Archive" onConfirm={() => archive.mutate()}>Archive</ConfirmButton>
              </>
            )}
          </div>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5" aria-label="Attendance statistics">
        {([
          ['Services attended', s?.total], ['Attendance rate', s?.percentage == null ? '—' : `${s.percentage}%`],
          ['Last attendance', s?.last ? formatDate(s.last.at) : '—'], ['This month', s?.thisMonth], ['This year', s?.thisYear],
        ] as const).map(([k, v]) => (
          <div key={k} className="rounded-xl border border-line bg-surface p-3">
            <dt className="text-xs text-muted">{k}</dt><dd className="font-display text-xl font-semibold">{v ?? '…'}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Details title="Personal information" items={[
            ['First name', m.firstName], ['Middle name', m.middleName], ['Last name', m.lastName], ['Gender', label(m.gender)],
            ['Date of birth', m.dateOfBirth === undefined ? undefined : formatDate(m.dateOfBirth)],
            ['Marital status', m.maritalStatus === undefined ? undefined : label(m.maritalStatus)],
            ['Phone', m.phone], ['Alternative phone', m.alternativePhone], ['Email', m.email], ['Address', m.address], ['Digital address', m.digitalAddress],
          ]} />
          <Details title="Church information" items={[
            ['Department', m.department?.name], ['Membership status', label(m.membershipStatus)], ['Category', label(m.membershipCategory)],
            ['Date joined', formatDate(m.dateJoined)], ['Baptism status', label(m.baptismStatus)], ['Date baptized', formatDate(m.dateBaptized)],
            ['Branch', m.branch], ['Worker', m.isWorker ? 'Yes' : 'No'], ['Occupation', m.occupation],
          ]} />
          <Details title="Emergency contact" items={[['Name', m.emergencyContactName], ['Phone', m.emergencyContactPhone], ['Relationship', m.emergencyContactRelationship]]} />
          <Details title="Registration information" items={[['Registration date', formatDate(m.registrationDate)], ['Registered by', m.registeredBy?.name], ['Notes', m.notes]]} />
        </div>
        <div>{can('qr.manage') && <QrSection member={m} />}</div>
      </div>

      <Card title="Attendance history" action={s?.last && <span className="text-xs text-muted">Last: {s.last.service}, {formatTime(s.last.at)}</span>}>
        {history.data ? (
          <>
            <AttendanceTable rows={history.data.items} hideMember />
            <Pagination {...history.data} onChange={setPage} />
          </>
        ) : <Spinner />}
      </Card>
    </div>
  );
}
