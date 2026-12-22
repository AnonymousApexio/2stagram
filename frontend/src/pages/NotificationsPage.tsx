import { AuthorLink } from '../components/AuthorLink';
import type { NotificationView } from '@2stagram/shared';
import { Link, useNavigate } from 'react-router';
import { PageControl } from '../components/ProfileElements';
import { Button } from '../components/ui/Button';
import { EmptyState, LoadingState, ErrorState } from '../components/ui/States';
import { useNotifications, useUnreadCount } from '../hooks/useNotifications';
import { ApiError } from '../services/api-client';
import styles from '../components/Notifications.module.css';

const date = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const actions = {
  like: 'a aimé votre contenu',
  comment: 'a commenté votre publication',
  reply: 'a répondu à votre commentaire',
  reshare: 'a repartagé votre publication',
  friend_request: 'vous a envoyé une demande d’amitié',
  friend_accepted: 'a accepté votre demande d’amitié',
  message: 'vous a envoyé un message',
};

function target(item: NotificationView) {
  if (item.type === 'message')
    return item.conversationId
      ? '/messages?conversation=' + item.conversationId
      : null;
  if (item.type === 'friend_request' || item.type === 'friend_accepted')
    return item.actor ? '/amis' : null;
  return item.postId ? '/publications/' + item.postId : null;
}

function Summary({
  item,
  textId,
}: {
  item: NotificationView;
  textId?: string;
}) {
  const actor = item.actor?.username;
  const unavailable =
    !item.postId && ['like', 'comment', 'reply', 'reshare'].includes(item.type);
  return (
    <>
      <span id={textId} className={styles.text}>
        {item.type === 'moderation' ? (
          <strong>Notification de modération</strong>
        ) : actor ? (
          actions[item.type]
        ) : (
          <>
            <strong>Un membre</strong> {actions[item.type]}
          </>
        )}
        {unavailable && <em> · Contenu indisponible</em>}
      </span>
      <time dateTime={item.createdAt}>
        {date.format(new Date(item.createdAt))}
      </time>
    </>
  );
}

function Count() {
  const count = useUnreadCount();
  if (count.isError)
    return (
      <Button variant="secondary" onClick={() => void count.refetch()}>
        Réessayer le compteur
      </Button>
    );
  if (!count.data) return null;
  const n = count.data.unreadCount;
  return (
    <span role="status">
      {n} {n === 1 ? 'non lue' : 'non lues'}
    </span>
  );
}

function readError(error: Error) {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'Notification indisponible.';
    if (error.status === 403) return 'Lecture non autorisée.';
  }
  return 'Lecture non confirmée. Réessayez.';
}

/** Shows only the current member's notifications, with individual read controls. */
export function NotificationsPage() {
  const { query, mark, read } = useNotifications();
  const navigate = useNavigate();
  const rows = new Map(
    query.data?.pages.flatMap((page) =>
      page.items.map((item) => [item.id, item] as const),
    ),
  );
  return (
    <section className={styles.page}>
      <header>
        <h1>Notifications</h1>
        <Count />
      </header>
      {query.isPending && <LoadingState />}
      {read.error && <p role="alert">{readError(read.error)}</p>}
      {query.isError && !query.isFetchNextPageError ? (
        <ErrorState
          message="Impossible de charger les notifications."
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          {query.isSuccess && !rows.size && (
            <EmptyState message="Aucune notification pour le moment." />
          )}
          <ul>
            {Array.from(rows.values(), (item) => {
              const to = target(item);
              const actorId = item.actor ? `notif-actor-${item.id}` : undefined;
              const textId = item.actor ? `notif-text-${item.id}` : undefined;
              const hintId = item.actor ? `notif-hint-${item.id}` : undefined;
              const content = <Summary item={item} textId={textId} />;
              return (
                <li
                  key={item.id}
                  className={item.isRead ? styles.read : styles.unread}
                >
                  {item.actor && (
                    <AuthorLink username={item.actor.username}>
                      <span className={styles.avatar} aria-hidden="true">
                        {Array.from(item.actor.username)
                          .slice(0, 2)
                          .join('')
                          .toUpperCase()}
                      </span>
                      <strong id={actorId}>{item.actor.username}</strong>
                    </AuthorLink>
                  )}
                  {item.isRead ? (
                    to ? (
                      <Link
                        className={styles.row}
                        to={to}
                        aria-labelledby={
                          actorId && textId ? `${actorId} ${textId}` : undefined
                        }
                      >
                        {content}
                      </Link>
                    ) : (
                      <div className={styles.row}>{content}</div>
                    )
                  ) : (
                    <>
                      <button
                        className={styles.row}
                        type="button"
                        disabled={read.isPending}
                        aria-labelledby={
                          actorId && textId && hintId
                            ? `${actorId} ${textId} ${hintId}`
                            : undefined
                        }
                        onClick={() =>
                          mark(
                            item.id,
                            to ? () => void navigate(to) : undefined,
                          )
                        }
                      >
                        {content}
                        <span className={styles.dot} aria-hidden="true" />
                        <span id={hintId} className={styles.hint}>
                          {to
                            ? 'Marquer comme lue et ouvrir'
                            : 'Marquer comme lue'}
                        </span>
                      </button>
                      {to && (
                        <button
                          className={styles.mark}
                          type="button"
                          disabled={read.isPending}
                          onClick={() => mark(item.id)}
                        >
                          Marquer comme lue
                        </button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <PageControl query={query} />
        </>
      )}
    </section>
  );
}
