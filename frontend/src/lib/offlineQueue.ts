// Scans made without a connection wait here until the server can validate them.
// Nothing counts as attendance until the server accepts it.
export interface QueuedScan {
  clientId: string;
  payload: string;
  serviceId: number;
  scannedAt: string;
}

const PAYLOAD = /^CHURCH_ATTENDANCE:[A-Za-z0-9_-]{43}$/;
const key = (userId: number) => `cms-scan-queue:${userId}`;

export function readQueue(userId: number): QueuedScan[] {
  try {
    return JSON.parse(localStorage.getItem(key(userId)) ?? '[]');
  } catch {
    return [];
  }
}

const write = (userId: number, items: QueuedScan[]) => localStorage.setItem(key(userId), JSON.stringify(items));

export type EnqueueResult = 'queued' | 'duplicate' | 'invalid' | 'full';

export function enqueue(userId: number, payload: string, serviceId: number, now = new Date()): EnqueueResult {
  if (!PAYLOAD.test(payload)) return 'invalid';
  const queue = readQueue(userId);
  if (queue.some((q) => q.payload === payload && q.serviceId === serviceId)) return 'duplicate';
  if (queue.length >= 1000) return 'full';
  const clientId = `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  write(userId, [...queue, { clientId, payload, serviceId, scannedAt: now.toISOString() }]);
  return 'queued';
}

export function removeFromQueue(userId: number, clientIds: string[]) {
  write(userId, readQueue(userId).filter((q) => !clientIds.includes(q.clientId)));
}
