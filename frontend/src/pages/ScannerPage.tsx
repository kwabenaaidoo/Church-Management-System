import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import QrScanner from 'qr-scanner';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw, UserPlus, Wifi, WifiOff, XCircle } from 'lucide-react';
import { api, ApiError } from '../services/api';
import { useOnline, useServices } from '../hooks';
import { useAuth } from '../hooks/useAuth';
import { Avatar, Button, Card, Field, PageHeader, Select } from '../components/ui';
import { ManualAttendanceDialog } from '../components/ManualAttendanceDialog';
import { enqueue, readQueue, removeFromQueue } from '../lib/offlineQueue';
import { cn, formatDate, formatTime } from '../lib/utils';
import type { CheckIn } from '../types';

type Result = { tone: 'ok' | 'warn' | 'bad'; title: string; message?: string; checkIn?: CheckIn };
type SyncItem = { clientId: string; status: 'recorded' | 'duplicate' | 'rejected'; message: string };

const TITLES: Record<string, string> = {
  INVALID_QR: 'Invalid QR code', MEMBER_NOT_FOUND: 'Member not found', QR_REVOKED: 'QR code disabled',
  MEMBER_INACTIVE: 'Member inactive', ALREADY_RECORDED: 'Already Recorded', NO_ACTIVE_SERVICE: 'No active service',
};
const RESULT_MS = 2500;

export default function ScannerPage() {
  const { user, can } = useAuth();
  const client = useQueryClient();
  const online = useOnline();
  const services = useServices('?pageSize=100', 20_000);
  const [chosen, setChosen] = useState<number>();
  const [result, setResult] = useState<Result | null>(null);
  const [camera, setCamera] = useState<'starting' | 'on' | 'denied' | 'unavailable'>('starting');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(() => readQueue(user!.id).length);
  const [manual, setManual] = useState(false);
  const [now, setNow] = useState(new Date());

  const active = services.data?.items.filter((s) => s.status === 'ACTIVE') ?? [];
  const selectable = services.data?.items.filter((s) => s.status === 'ACTIVE' || (can('attendance.modify') && s.status !== 'CANCELLED')) ?? [];
  const service = selectable.find((s) => s.id === chosen) ?? active[0];

  const summary = useQuery({
    queryKey: ['summary', service?.id],
    queryFn: () => api.get<{ count: number; last: CheckIn | null }>(`/services/${service!.id}/summary`),
    enabled: !!service,
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // ---- offline queue ----
  const syncing = useRef(false);
  const sync = useCallback(async () => {
    if (syncing.current || !readQueue(user!.id).length) return;
    syncing.current = true;
    try {
      let recorded = 0;
      const rejected: string[] = [];
      while (readQueue(user!.id).length) {
        const batch = readQueue(user!.id).slice(0, 100);
        const results = await api.post<SyncItem[]>('/attendance/sync', { scans: batch }, 30_000);
        recorded += results.filter((r) => r.status === 'recorded').length;
        rejected.push(...results.filter((r) => r.status === 'rejected').map((r) => r.message));
        removeFromQueue(user!.id, results.map((r) => r.clientId));
      }
      if (recorded) toast.success(`${recorded} queued scan(s) recorded`);
      if (rejected.length) toast.error(`${rejected.length} queued scan(s) rejected: ${rejected[0]}`, { duration: 15_000 });
      void client.invalidateQueries();
    } catch {
      // Still offline or server trouble: keep the queue and try again later.
    } finally {
      syncing.current = false;
      setPending(readQueue(user!.id).length);
    }
  }, [client, user]);

  useEffect(() => {
    void sync();
    const t = setInterval(() => void sync(), 15_000);
    window.addEventListener('online', sync);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', sync);
    };
  }, [sync]);

  // ---- scanning ----
  const busy = useRef(false);
  const lastSeen = useRef({ payload: '', at: 0 });

  const handle = async (payload: string) => {
    // A card held in front of the camera decodes many times a second.
    if (busy.current || (payload === lastSeen.current.payload && Date.now() - lastSeen.current.at < 6000)) {
      if (payload === lastSeen.current.payload) lastSeen.current.at = Date.now();
      return;
    }
    busy.current = true;
    lastSeen.current = { payload, at: Date.now() };
    try {
      if (!service) {
        setResult({ tone: 'bad', title: 'No active service', message: 'Ask an administrator to activate a service.' });
        return;
      }
      const override = service.status !== 'ACTIVE';
      try {
        if (!navigator.onLine) throw new ApiError('Offline', 0, 'NETWORK');
        const checkIn = await api.post<CheckIn>('/attendance/scan', { payload, serviceId: service.id, override }, 8000);
        setResult({ tone: 'ok', title: 'Attendance Recorded', checkIn });
        toast.success(`Attendance recorded: ${checkIn.member.name}`);
        navigator.vibrate?.(80);
        void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'photo' });
      } catch (e) {
        const error = e as ApiError;
        if (error.code === 'NETWORK') {
          const outcome = override ? 'invalid' : enqueue(user!.id, payload, service.id);
          setPending(readQueue(user!.id).length);
          setResult(
            outcome === 'queued'
              ? { tone: 'warn', title: 'Saved offline', message: 'Not yet verified. It will be checked and recorded when the connection returns.' }
              : outcome === 'duplicate'
                ? { tone: 'warn', title: 'Already queued', message: 'This card is waiting to sync.' }
                : { tone: 'bad', title: 'Network error', message: 'This scan could not be saved.' },
          );
          return;
        }
        const checkIn = error.data as CheckIn | undefined;
        const duplicate = error.code === 'ALREADY_RECORDED';
        setResult({ tone: duplicate ? 'warn' : 'bad', title: TITLES[error.code] ?? 'Scan failed', message: error.message, checkIn });
        if (duplicate) toast.warning(error.message);
        else toast.error(error.message);
        navigator.vibrate?.([60, 60, 60]);
      }
    } finally {
      setTimeout(() => {
        busy.current = false;
        setResult(null); // resume automatically
      }, RESULT_MS);
    }
  };
  const handleRef = useRef(handle);
  handleRef.current = handle;

  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let scanner: QrScanner | null = null;
    let cancelled = false;
    setCamera('starting');
    (async () => {
      try {
        // Ask directly first: the scanning library hides why the camera failed.
        const probe = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        probe.getTracks().forEach((t) => t.stop());
        if (cancelled || !video.current) return;
        scanner = new QrScanner(video.current, (r) => void handleRef.current(r.data), {
          returnDetailedScanResult: true,
          preferredCamera: 'environment',
          maxScansPerSecond: 8,
          // Scan the central square of the frame.
          calculateScanRegion: (v) => {
            const size = Math.round(Math.min(v.videoWidth, v.videoHeight) * 0.85);
            return { x: (v.videoWidth - size) / 2, y: (v.videoHeight - size) / 2, width: size, height: size, downScaledWidth: 600, downScaledHeight: 600 };
          },
        });
        await scanner.start();
        if (cancelled) scanner.destroy();
        else setCamera('on');
      } catch (e) {
        if (!cancelled) setCamera((e as DOMException)?.name === 'NotAllowedError' ? 'denied' : 'unavailable');
      }
    })();
    return () => {
      cancelled = true;
      scanner?.destroy();
    };
  }, [attempt]);

  const Icon = result?.tone === 'ok' ? CheckCircle2 : result?.tone === 'warn' ? (result.title === 'Saved offline' ? CloudOff : AlertTriangle) : XCircle;
  const last = summary.data?.last;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Attendance Scanner" subtitle={<>{formatDate(now.toISOString())} · {now.toLocaleTimeString()}</>}>
        <span role="status" className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold', online ? 'bg-ok/10 text-ok' : 'bg-bad/10 text-bad')}>
          {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />} {online ? 'Online' : 'Offline'}
        </span>
        <Button variant="secondary" size="sm" onClick={() => setManual(true)}><UserPlus className="size-4" /> Manual entry</Button>
      </PageHeader>

      {pending > 0 && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg bg-warn/10 px-4 py-2 text-sm text-warn">
          <span>{pending} scan(s) waiting to sync. Not counted yet.</span>
          <Button size="sm" variant="secondary" onClick={() => void sync()}><RefreshCw className="size-4" /> Sync now</Button>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-[1fr_18rem]">
        <div>
          <div className="relative mx-auto aspect-square w-full max-w-md overflow-hidden rounded-2xl bg-black">
            <video ref={video} className="size-full object-cover" muted playsInline />
            {camera === 'on' && !result && (
              <div aria-hidden className="pointer-events-none absolute inset-[12%] rounded-2xl border-4 border-[#e8b84b]/90">
                <div className="animate-sweep absolute inset-x-2 h-0.5 bg-[#e8b84b]" />
              </div>
            )}
            {camera !== 'on' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
                {camera === 'starting' && <p>Starting camera…</p>}
                {camera === 'denied' && <><p className="font-semibold">Scanner permission denied</p><p className="text-sm">Allow camera access in your browser settings, then try again.</p></>}
                {camera === 'unavailable' && <><p className="font-semibold">Camera unavailable</p><p className="text-sm">Check that a camera is connected, not in use, and that this page uses HTTPS.</p></>}
                {camera !== 'starting' && <Button variant="secondary" className="text-text" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
              </div>
            )}
            <div aria-live="assertive">
              {result && (
                <div
                  data-testid="scan-result"
                  className={cn('absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white',
                    result.tone === 'ok' ? 'bg-emerald-700' : result.tone === 'warn' ? 'bg-amber-700' : 'bg-rose-700')}
                >
                  <Icon className="animate-pop size-20" aria-hidden />
                  <p className="text-2xl font-bold">{result.title}</p>
                  {result.checkIn && (
                    <>
                      <p className="font-display text-xl">{result.checkIn.member.name}</p>
                      <p>Member ID: {result.checkIn.member.memberId}</p>
                      <p>Department: {result.checkIn.member.department ?? '—'}</p>
                      <p>Time: {formatTime(result.checkIn.checkInTime)}</p>
                    </>
                  )}
                  {result.message && <p className="text-sm">{result.message}</p>}
                </div>
              )}
            </div>
          </div>
          <p className="mt-3 text-center font-display text-lg font-semibold tracking-wide">SCAN MEMBER QR CODE</p>
          <p className="text-center text-sm text-muted">Point the camera at the member’s QR code.</p>
        </div>

        <div className="space-y-4">
          <Card>
            <Field label="Current service">
              <Select value={service?.id ?? ''} onChange={(e) => setChosen(Number(e.target.value))}>
                {!service && <option value="">No active service</option>}
                {selectable.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} · {formatDate(s.serviceDate)}{s.status !== 'ACTIVE' ? ` (${s.status.toLowerCase()})` : ''}</option>
                ))}
              </Select>
            </Field>
            {service && service.status !== 'ACTIVE' && <p className="mt-2 text-xs text-warn">Administrator override: this service is not active.</p>}
          </Card>
          <Card>
            <p className="text-sm text-muted">Checked in</p>
            <p className="font-display text-5xl font-semibold" data-testid="checked-in">{summary.data?.count ?? 0}</p>
          </Card>
          <Card title="Last scanned">
            {last ? (
              <div className="flex items-center gap-3">
                <Avatar id={last.member.id} name={last.member.name} version={last.member.photoVersion} />
                <div className="text-sm">
                  <p className="font-semibold">{last.member.name}</p>
                  <p className="text-muted">{last.member.memberId} · {formatTime(last.checkInTime)}</p>
                </div>
              </div>
            ) : <p className="text-sm text-muted">No check-ins yet.</p>}
          </Card>
        </div>
      </div>
      <ManualAttendanceDialog open={manual} onClose={() => setManual(false)} defaultServiceId={service?.id} />
    </div>
  );
}
