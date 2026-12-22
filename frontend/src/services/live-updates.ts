import type { QueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { CURRENT_USER_KEY } from '../hooks/useCurrentUser';
import { ApiError } from './api-client';

function connect(client: QueryClient, viewer: number) {
  const socket = io({ transports: ['websocket'], withCredentials: true });
  const notifications = () =>
    void client.invalidateQueries({ queryKey: ['notifications', viewer] });
  const messages = () =>
    void client.invalidateQueries({ queryKey: ['private-messages', viewer] });
  function refresh() {
    notifications();
    messages();
    void client.invalidateQueries({ queryKey: ['relations'] });
  }
  socket.on('connect', refresh);
  socket.on('notification:created', () => {
    notifications();
    void client.invalidateQueries({ queryKey: ['relations'] });
  });
  socket.on('conversation:changed', messages);
  socket.on('access:changed', () => {
    for (const key of [
      'private-messages',
      'notifications',
      'relations',
      'profile',
      'posts',
      'members',
      'hashtags',
    ]) {
      void client.resetQueries({ queryKey: [key] });
    }
  });
  let closed = false;
  socket.on('disconnect', (reason) => {
    if (reason !== 'io server disconnect') return;
    // Rotation retires the old cookie. Never reconnect for a lost session.
    void client.invalidateQueries({ queryKey: CURRENT_USER_KEY }).then(() => {
      const state = client.getQueryState<{ id: number }>(CURRENT_USER_KEY);
      if (
        !closed &&
        state?.status === 'success' &&
        !state.isInvalidated &&
        state.data?.id === viewer
      )
        socket.connect();
    });
  });
  return () => {
    closed = true;
    socket.removeAllListeners();
    socket.disconnect();
  };
}

/** Keeps one socket per current session. Events carry no trusted application data. */
export function startUpdates(client: QueryClient) {
  let viewer: number | undefined;
  let close: (() => void) | undefined;
  function sync() {
    const state = client.getQueryState<{ id: number }>(CURRENT_USER_KEY);
    const unauthorized =
      state?.status === 'error' &&
      state.error instanceof ApiError &&
      state.error.status === 401;
    if (state && state.status !== 'success' && !unauthorized) return;
    const id = state?.status === 'success' ? state.data?.id : undefined;
    if (id === viewer) return;
    const previous = viewer;
    const stop = close;
    viewer = id;
    close = undefined;
    stop?.();
    if (previous !== undefined) {
      client.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      });
    }
    if (id !== undefined) close = connect(client, id);
  }
  sync();
  const unsubscribe = client.getQueryCache().subscribe(sync);
  return () => {
    unsubscribe();
    close?.();
  };
}
