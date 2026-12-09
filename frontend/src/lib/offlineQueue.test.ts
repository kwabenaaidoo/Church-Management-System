import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enqueue, readQueue, removeFromQueue } from './offlineQueue';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
const code = (c: string) => `CHURCH_ATTENDANCE:${c.repeat(43)}`;

describe('offline scan queue', () => {
  beforeEach(() => store.clear());

  it('queues each member once per service', () => {
    expect(enqueue(1, code('a'), 5)).toBe('queued');
    expect(enqueue(1, code('a'), 5)).toBe('duplicate');
    expect(enqueue(1, code('a'), 6)).toBe('queued');
    expect(readQueue(1)).toHaveLength(2);
  });

  it('ignores codes that are not ours and keeps users separate', () => {
    expect(enqueue(1, 'https://example.com', 5)).toBe('invalid');
    enqueue(1, code('b'), 5);
    expect(readQueue(2)).toEqual([]);
  });

  it('removes only the synced items', () => {
    enqueue(1, code('a'), 5);
    enqueue(1, code('b'), 5);
    removeFromQueue(1, [readQueue(1)[0].clientId]);
    expect(readQueue(1).map((q) => q.payload)).toEqual([code('b')]);
  });
});
