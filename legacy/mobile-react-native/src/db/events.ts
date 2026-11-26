// Tiny pub/sub so screens refresh after local writes or a sync pull,
// and so the sync engine knows there is something new to push.

export type ChangeSource = 'local' | 'remote';
type Listener = (source: ChangeSource) => void;
const listeners = new Set<Listener>();

export function onDataChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** A record was written on this device (and queued for sync). */
export function notifyLocalChange(): void {
  listeners.forEach((fn) => fn('local'));
}

/** Records arrived from the cloud. */
export function notifyRemoteChange(): void {
  listeners.forEach((fn) => fn('remote'));
}
