import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { onDataChanged } from '../db/events';
import { getSyncState, subscribeSync, SyncState } from '../sync/syncEngine';

/**
 * Load data for a screen; reloads when the screen regains focus and whenever
 * records change locally or arrive from the cloud.
 */
export function useLiveQuery<T>(loader: () => Promise<T>, deps: unknown[], initial: T) {
  const [data, setData] = useState<T>(initial);
  const [loading, setLoading] = useState(true);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const reload = useCallback(async () => {
    try {
      const result = await loaderRef.current();
      setData(result);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  useEffect(() => onDataChanged(() => void reload()), [reload]);

  return { data, loading, reload };
}

export function useSyncState(): SyncState {
  const [s, setS] = useState<SyncState>(getSyncState());
  useEffect(() => subscribeSync(setS), []);
  return s;
}
