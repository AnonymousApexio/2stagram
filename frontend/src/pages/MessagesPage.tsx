import { useLayoutEffect, useRef, useState } from 'react';
import { NewConversation } from '../components/ConversationForms';
import { ConversationHistory } from './ConversationHistory';
import { useConversationAction } from '../hooks/useConversationAction';

import { useLocation, useSearchParams } from 'react-router';
import { Button } from '../components/ui/Button';
import { ErrorState, LoadingState } from '../components/ui/States';
import { MemberAvatar } from '../components/ProfileElements';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { usePrivateConversations } from '../hooks/usePrivateMessages';
import styles from './MessagesPage.module.css';

function Inbox({ viewer }: { viewer: number }) {
  const location = useLocation();
  const action = useConversationAction(viewer);
  const [mode, setMode] = useState<'direct' | 'group'>();
  function choose(next?: 'direct' | 'group') {
    action.reset();
    setMode(next);
  }
  const [opening, setOpening] = useState(false);
  const [previous, setPrevious] = useState(location);
  if (previous !== location) {
    setPrevious(location);
    setMode(undefined);
    setOpening(false);
  }
  const current = useRef<typeof location | null>(null);
  // A back/forward navigation can change the thread without unmounting the inbox.
  useLayoutEffect(() => {
    current.current = location;
    return () => {
      current.current = null;
    };
  }, [location]);
  const [params, setParams] = useSearchParams();
  const { query, restart } = usePrivateConversations(viewer);
  async function open(id: number | undefined) {
    if (!id || current.current !== location) return;
    setOpening(true);
    const seen = new Set<string>();
    let result = await query.refetch();
    while (
      current.current === location &&
      result.isSuccess &&
      !result.data.pages.some((page) =>
        page.items.some((item) => item.conversationId === id),
      )
    ) {
      const cursor = result.data.pages.at(-1)?.nextCursor;
      if (!cursor || seen.has(cursor)) break;
      seen.add(cursor);
      result = await query.fetchNextPage();
    }
    if (current.current !== location) return;
    setOpening(false);
    setMode(undefined);
    void setParams({ conversation: String(id) });
  }
  if (query.isPending)
    return <LoadingState label="Chargement des conversations…" />;
  if (query.isError)
    return (
      <ErrorState
        message="Impossible de charger les conversations."
        onRetry={restart}
      />
    );
  const rows = query.data.pages
    .flatMap((page) => page.items)
    .filter(
      (item) =>
        item.conversationId !== action.leaving &&
        (!('members' in item) ||
          (item.id === item.conversationId &&
            item.members.some((member) => member.userId === viewer))),
    );
  const busy = action.pending || opening;
  const selected = rows.find(
    (item) => String(item.conversationId) === params.get('conversation'),
  );
  return (
    <div className={styles.columns}>
      <section aria-label="Conversations" className={styles.panel}>
        <Button disabled={busy} onClick={() => choose('direct')}>
          Nouvelle conversation
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => choose('group')}
        >
          Nouveau groupe
        </Button>
        {!rows.length && <p>Aucune conversation privée.</p>}
        {rows.map((item) => (
          <button
            type="button"
            className={styles.contact}
            key={item.conversationId}
            disabled={busy}
            aria-pressed={!mode && selected === item}
            onClick={() => {
              choose();
              void setParams({ conversation: String(item.conversationId) });
            }}
          >
            <MemberAvatar username={item.username} avatarUrl={null} />
            <span className={styles.summary}>
              <strong>{item.username}</strong>
              {'lastMessage' in item &&
                item.lastMessage &&
                selected !== item && (
                  <span aria-hidden="true" className={styles.preview}>
                    {item.lastMessage.unavailable
                      ? item.lastMessage.isDeleted && !item.lastMessage.isMasked
                        ? 'Message supprimé'
                        : 'Message indisponible'
                      : item.lastMessage.attachment
                        ? item.lastMessage.attachment.mimeType === 'video/mp4'
                          ? 'Vidéo jointe'
                          : 'Image jointe'
                        : item.lastMessage.body}
                  </span>
                )}
            </span>
            {item.unreadCount > 0 && (
              <span
                className={styles.badge}
                aria-label={item.unreadCount + ' non lus'}
              >
                {item.unreadCount}
              </span>
            )}
          </button>
        ))}
        {query.hasNextPage && (
          <Button
            variant="secondary"
            disabled={query.isFetching}
            onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
          >
            Voir plus de conversations
          </Button>
        )}
      </section>
      <section className={styles.panel} aria-label="Historique">
        {action.error && <p role="alert">{action.error}</p>}
        {mode ? (
          <NewConversation
            key={mode}
            group={mode === 'group'}
            viewer={viewer}
            pending={busy}
            cancel={() => choose()}
            create={(input) =>
              action.run({ kind: 'create', input }, (id) => void open(id))
            }
          />
        ) : selected ? (
          <ConversationHistory
            key={selected.conversationId}
            action={action}
            close={() => {
              if (current.current === location)
                void setParams({}, { replace: true });
            }}
            group={
              'isGroup' in selected && selected.isGroup ? selected : undefined
            }
            viewer={viewer}
            id={selected.conversationId}
            username={selected.username}
          />
        ) : (
          <p>
            {params.has('conversation')
              ? 'Conversation indisponible.'
              : 'Sélectionnez une conversation.'}
          </p>
        )}
      </section>
    </div>
  );
}

/** Shows the signed-in member’s private and group conversations. */
export function MessagesPage() {
  const user = useCurrentUser();
  return (
    <section className={styles.page}>
      <h1>Messages</h1>
      {user.isSuccess && <Inbox key={user.data.id} viewer={user.data.id} />}
    </section>
  );
}
