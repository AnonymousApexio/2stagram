import { useState } from 'react';
import { GroupControls } from '../components/GroupControls';
import type { useConversationAction } from '../hooks/useConversationAction';
import type { ConversationSummary } from '@2stagram/shared';
import { AttachedMedia } from '../components/MessageAttachment';
import { MessageComposer } from '../components/MessageComposer';
import { Button } from '../components/ui/Button';
import { ErrorState, LoadingState } from '../components/ui/States';
import styles from './MessagesPage.module.css';
import { usePrivateMessages } from '../hooks/usePrivateMessages';
const date = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Shows authorized messages and actions for a single selected conversation. */
export function ConversationHistory({
  viewer,
  id,
  username,
  group,
  action,
  close,
}: {
  group?: ConversationSummary;
  action: ReturnType<typeof useConversationAction>;
  close: () => void;
  viewer: number;
  id: number;
  username: string;
}) {
  const [deleting, setDeleting] = useState<number>();
  const { query, restart } = usePrivateMessages(viewer, id);
  if (query.isPending) return <LoadingState label="Chargement des messages…" />;
  if (query.isError)
    return (
      <ErrorState message="Conversation indisponible." onRetry={restart} />
    );
  const messages = query.data.pages.flatMap((page) => page.items).reverse();
  return (
    <>
      <h2>{username}</h2>
      {group && (
        <GroupControls
          group={group}
          viewer={viewer}
          action={action}
          close={close}
        />
      )}

      <p className={styles.note}>
        Ouvrir la conversation ou envoyer un message ne marque pas les messages
        comme lus.
      </p>
      {query.hasNextPage && (
        <Button
          variant="secondary"
          disabled={query.isFetching}
          onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
        >
          Messages précédents
        </Button>
      )}
      {!messages.length && <p>Aucun message dans cette conversation.</p>}
      <ol className={styles.messages}>
        {messages.map((item) => (
          <li
            key={item.messageId}
            className={item.mine ? styles.mine : styles.theirs}
          >
            {item.unavailable ? (
              <em>
                {'isDeleted' in item && item.isDeleted && !item.isMasked
                  ? 'Message supprimé'
                  : 'Message indisponible'}
              </em>
            ) : (
              <>
                <strong>
                  {item.mine
                    ? 'Vous'
                    : 'author' in item
                      ? item.author.username
                      : username}
                </strong>
                {item.body !== null && <p>{item.body}</p>}
                {'attachment' in item && item.attachment && (
                  <AttachedMedia
                    key={item.attachment.url}
                    url={item.attachment.url}
                    video={item.attachment.mimeType === 'video/mp4'}
                  />
                )}
                {item.mine &&
                  (!('author' in item) || item.author.id === viewer) &&
                  (deleting === item.messageId ? (
                    <div className={styles.row}>
                      <Button
                        variant="danger"
                        disabled={action.pending}
                        onClick={() =>
                          action.run(
                            { kind: 'delete', id, messageId: item.messageId },
                            () => setDeleting(undefined),
                          )
                        }
                      >
                        Confirmer la suppression
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={action.pending}
                        onClick={() => setDeleting(undefined)}
                      >
                        Annuler
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      disabled={action.pending}
                      onClick={() => setDeleting(item.messageId)}
                    >
                      Supprimer
                    </Button>
                  ))}
              </>
            )}
            <time dateTime={item.sentAt}>
              {date.format(new Date(item.sentAt))}
            </time>
          </li>
        ))}
      </ol>
      <MessageComposer
        viewer={viewer}
        id={id}
        bound={messages.findLast((item) => !item.unavailable)?.messageId}
      />
    </>
  );
}
