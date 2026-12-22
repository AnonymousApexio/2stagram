import { pendingRecipients } from './repositories/activity.ts';
import type { Server as HttpServer } from 'node:http';
import type Database from 'better-sqlite3';
import type { RequestHandler } from 'express';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { and, eq } from 'drizzle-orm';
import { conversationMembers, users } from '@2stagram/shared/db';
import type { SqliteSessionStore } from './lib/session-store.ts';
import { memberAccess } from './repositories/profile.ts';

const handshake = z.object({ sessionID: z.string().min(1) });
type Change =
  'conversation:changed' | 'notification:created' | 'access:changed';
const recipient = z.object({ recipientId: z.number() });
const invited = z.object({ memberIds: z.array(z.number()) });
const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_SOCKETS_PER_USER = 10;

/** Sends empty invalidation events only. Every subsequent read still checks HTTP permissions. */
export function liveUpdates(
  database: Database.Database,
  store: SqliteSessionStore,
  session: RequestHandler,
  origins: string[],
) {
  const db = drizzle(database);
  const access = memberAccess(db);
  const connections = new Map<Socket, { sid: string; user: number }>();
  function valid(sid: string) {
    let account: number | undefined;
    store.get(sid, (err, data) => {
      if (!err && data?.userId)
        account = db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, data.userId), access.active))
          .get()?.id;
    });
    return account;
  }
  function attachLiveUpdates(server: HttpServer) {
    const io = new Server(server, {
      serveClient: false,
      transports: ['websocket'],
      allowRequest: (req, done) =>
        done(null, origins.includes(req.headers.origin ?? '')),
    });
    io.engine.use(session);
    io.use((socket, next) => {
      const sid = handshake.safeParse(socket.request).data?.sessionID;
      const user = sid && valid(sid);
      if (!sid || !user) return next(new Error('Session requise'));
      let count = 0;
      for (const current of connections.values())
        if (current.user === user) count += 1;
      if (count >= MAX_SOCKETS_PER_USER)
        return next(new Error('Trop de connexions simultanées'));
      connections.set(socket, { sid, user });
      socket.once('disconnect', () => connections.delete(socket));
      next();
    });
    return () => {
      io.disconnectSockets(true);
      io.engine.close();
    };
  }
  function notify(viewers: Set<number>, event: Change) {
    for (const [socket, { user, sid }] of connections) {
      if (!viewers.has(user)) continue;
      if (valid(sid) !== user) socket.disconnect(true);
      else socket.emit(event);
    }
  }
  function thread(id: number, actor: number, removed?: string) {
    const rows = db
      .select({ id: users.id })
      .from(conversationMembers)
      .innerJoin(users, eq(users.id, conversationMembers.userId))
      .where(
        and(eq(conversationMembers.conversationId, id), access.visible(actor)),
      )
      .all();
    const ids = new Set(rows.map((row) => row.id));
    notify(ids, 'conversation:changed');
    if (removed)
      notify(
        new Set([removed === 'me' ? actor : Number(removed)]),
        'access:changed',
      );
  }
  const observe: RequestHandler = (req, res, next) => {
    if (connections.size && MUTATION_METHODS.has(req.method)) {
      const recipients = new Set<number>();
      const actor = req.session?.userId;
      const sid = req.sessionID;
      const path = req.path.split('/').filter(Boolean);
      const [area, identifier, operation, member] = path;
      res.once('finish', () => {
        if (res.statusCode >= 300) return;
        try {
          if (
            (area === 'auth' && identifier === 'reset-password') ||
            area === 'moderation'
          ) {
            for (const [socket, identity] of connections) {
              if (valid(identity.sid) !== identity.user)
                socket.disconnect(true);
            }
            if (area === 'auth') return;
          }
          if (!actor) return;
          if (recipients.size) notify(recipients, 'notification:created');
          if (
            area === 'profile' &&
            (identifier === 'credentials' ||
              identifier === 'change-password' ||
              req.method === 'DELETE')
          ) {
            notify(new Set([actor]), 'access:changed');
          } else if (
            area === 'auth' &&
            (identifier === 'logout' || identifier === 'login')
          ) {
            for (const [socket, current] of connections)
              if (current.sid === sid) socket.disconnect(true);
          } else if (area === 'conversations') {
            if (!identifier) {
              const pair = recipient.safeParse(req.body).data;
              const others = pair
                ? [pair.recipientId]
                : (invited.safeParse(req.body).data?.memberIds ?? []);
              notify(new Set([actor, ...others]), 'conversation:changed');
            } else if (operation === 'read')
              notify(new Set([actor]), 'conversation:changed');
            else
              thread(
                Number(identifier),
                actor,
                operation === 'members' && req.method === 'DELETE'
                  ? member
                  : undefined,
              );
          } else if (area === 'friends' && identifier === 'requests') {
            if (!operation) {
              const targetId = recipient.safeParse(req.body).data?.recipientId;
              if (targetId !== undefined)
                notify(new Set([targetId]), 'notification:created');
            } else if (member === 'accept')
              notify(new Set([Number(operation)]), 'notification:created');
          } else if (
            area === 'blocks' ||
            (area === 'friends' && req.method === 'DELETE')
          ) {
            notify(new Set([actor, Number(identifier)]), 'access:changed');
          } else if (area === 'notifications')
            notify(new Set([actor]), 'notification:created');
        } catch {
          // Never let an unavailable database leak a stale event or fail a completed write.
          for (const socket of connections.keys()) socket.disconnect(true);
        }
      });
      return pendingRecipients.run(recipients, () => next());
    }
    next();
  };
  return { observe, attachLiveUpdates };
}
