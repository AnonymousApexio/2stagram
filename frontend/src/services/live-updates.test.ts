import { QueryClient } from '@tanstack/react-query';
import { it, expect, vi } from 'vitest';
import { ApiError } from './api-client';
import { startUpdates } from './live-updates';
const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('socket.io-client', () => ({ io: open }));
it('should_refresh_only_scoped_data_and_stop_when_the_session_ends', () => {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const reset = vi.spyOn(client, 'resetQueries');
  const handlers = new Map<string, (arg?: string) => void>();
  const socket = {
    disconnect: vi.fn(),
    on: (key: string, cb: (arg?: string) => void) => handlers.set(key, cb),
    emit: (key: string, arg?: string) => handlers.get(key)?.(arg),
    removeAllListeners: () => handlers.clear(),
  };
  open.mockReturnValue(socket);
  const stop = startUpdates(client);
  expect(open).not.toHaveBeenCalled();
  client.setQueryData(['auth', 'me'], { id: 5 });
  expect(open).toHaveBeenCalledOnce();
  socket.emit('notification:created');
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['notifications', 5] });
  const unread = ['private-messages', 5, 'unread-count'];
  const other = ['private-messages', 6, 'unread-count'];
  client.setQueryData(unread, { unreadCount: 8 });
  client.setQueryData(other, { unreadCount: 9 });
  socket.emit('conversation:changed');
  expect(client.getQueryState(unread)?.isInvalidated).toBe(true);
  expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: ['private-messages', 5],
  });
  socket.emit('access:changed');
  expect(reset).toHaveBeenCalled();
  const before = invalidate.mock.calls.length;
  socket.emit('connect');
  expect(invalidate.mock.calls.length).toBeGreaterThan(before);
  const current = invalidate.mock.calls.length;
  socket.emit('disconnect', 'transport close');
  expect(invalidate.mock.calls.length).toBe(current);
  socket.emit('disconnect', 'io server disconnect');
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['auth', 'me'] });
  client.clear();
  expect(socket.disconnect).toHaveBeenCalledOnce();
  socket.emit('notification:created');
  expect(handlers.size).toBe(0);
  stop();
});

it('should_reconnect_only_after_rechecking_the_rotated_session', async () => {
  const client = new QueryClient();
  const connect = vi.fn();
  const listeners = new Map<string, (arg: string) => void>();
  open.mockReturnValue({
    connect,
    disconnect: vi.fn(),
    removeAllListeners: () => listeners.clear(),
    on: (key: string, cb: (arg: string) => void) => listeners.set(key, cb),
  });
  const stop = startUpdates(client);
  client.setQueryData(['auth', 'me'], { id: 2 });
  const refresh = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
  listeners.get('disconnect')?.('io server disconnect');
  expect(connect).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(connect).toHaveBeenCalledOnce());
  expect(refresh).toHaveBeenCalledWith({ queryKey: ['auth', 'me'] });
  stop();
  client.clear();
});

it('should_keep_cache_on_transient_errors_and_purge_on_401_or_account_switch', async () => {
  const client = new QueryClient();
  const makeSocket = () => ({
    disconnect: vi.fn(),
    on: vi.fn(),
    removeAllListeners: vi.fn(),
  });
  const first = makeSocket();
  const second = makeSocket();
  open.mockReset().mockReturnValueOnce(first).mockReturnValueOnce(second);
  const stop = startUpdates(client);
  client.setQueryData(['auth', 'me'], { id: 5 });
  client.setQueryData(['private-messages', 5], { items: ['secret'] });

  // Transient 502 error must NOT drop the socket or purge cached data.
  await client
    .fetchQuery({
      queryKey: ['auth', 'me'],
      queryFn: () => Promise.reject(new ApiError(502, 'BAD_GATEWAY', 'Err')),
      retry: false,
    })
    .catch(() => undefined);
  expect(first.disconnect).not.toHaveBeenCalled();
  expect(client.getQueryData(['private-messages', 5])).toEqual({
    items: ['secret'],
  });

  // Switching to another account purges non-auth cache and reconnects.
  client.setQueryData(['auth', 'me'], { id: 6 });
  expect(first.disconnect).toHaveBeenCalledOnce();
  expect(client.getQueryData(['private-messages', 5])).toBeUndefined();
  expect(open).toHaveBeenCalledTimes(2);

  // 401 error disconnects and purges non-auth cache.
  client.setQueryData(['private-messages', 6], { items: ['other'] });
  await client
    .fetchQuery({
      queryKey: ['auth', 'me'],
      queryFn: () =>
        Promise.reject(new ApiError(401, 'AUTHENTICATION_FAILED', 'No')),
      retry: false,
    })
    .catch(() => undefined);
  expect(second.disconnect).toHaveBeenCalledOnce();
  expect(client.getQueryData(['private-messages', 6])).toBeUndefined();
  stop();
});
