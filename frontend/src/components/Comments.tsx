import { AuthorLink } from './AuthorLink';
import { ReportForm } from './ReportForm';
import { ApiError } from '../services/api-client';
import { useState } from 'react';
import type { CommentView, PublicUser } from '@2stagram/shared';
import { useComments, useCommentAction } from '../hooks/useComments';
import { MemberAvatar, PageControl } from './ProfileElements';
import { Button } from './ui/Button';
import { LoadingState, ErrorState } from './ui/States';
import { CommentForm } from './CommentForm';
import styles from './Comments.module.css';

type Viewer = Pick<PublicUser, 'id' | 'role'>;
interface RowProps {
  item: CommentView;
  viewer: Viewer;
}

function CommentActions({ item, viewer }: RowProps) {
  const [mode, setMode] = useState<'reply' | 'edit' | 'delete'>();
  const { pending, run, error, reset } = useCommentAction(item.postId);
  const id = item.commentId;
  const mine = viewer.id === item.author?.id;
  const canDelete =
    mine || viewer.role === 'admin' || viewer.role === 'moderator';
  const close = () => {
    setMode(undefined);
    reset();
  };
  if (mode === 'reply' || mode === 'edit')
    return (
      <CommentForm
        postId={item.postId}
        original={mode === 'edit' ? item : undefined}
        parentId={mode === 'reply' ? id : undefined}
        close={close}
      />
    );
  return (
    <>
      {mode === 'delete' ? (
        <>
          <p>Supprimer ce commentaire ?</p>
          <div className={styles.actions}>
            <Button disabled={pending} variant="secondary" onClick={close}>
              Annuler
            </Button>
            <Button
              loading={pending}
              variant="danger"
              onClick={() => run({ kind: 'remove', id })}
            >
              Confirmer la suppression
            </Button>
          </div>
        </>
      ) : (
        <div className={[styles.actions, styles.links].join(' ')}>
          {(['like', 'dislike'] as const).map((vote) => {
            const selected = item.myReaction === vote;
            return (
              <button
                type="button"
                key={vote}
                disabled={pending}
                aria-pressed={selected}
                onClick={() =>
                  run({ kind: 'vote', id, vote: selected ? null : vote })
                }
              >
                {vote === 'like'
                  ? 'J’aime ' + item.likeCount
                  : 'Je n’aime pas ' + item.dislikeCount}
              </button>
            );
          })}
          <button
            type="button"
            disabled={pending}
            onClick={() => setMode('reply')}
          >
            Répondre
          </button>
          {mine && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setMode('edit')}
            >
              Modifier
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                reset();
                setMode('delete');
              }}
            >
              Supprimer
            </button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function CommentRow({ item, viewer }: RowProps) {
  if (item.deleted || !item.author)
    return <p className={styles.removed}>Commentaire supprimé</p>;
  return (
    <article
      aria-label={'Commentaire de ' + item.author.username}
      className={styles.comment}
    >
      <AuthorLink username={item.author.username}>
        <MemberAvatar {...item.author} />
        <strong>
          {item.author.username}
          {item.author.id === viewer.id ? ' (vous)' : ''}
        </strong>
      </AuthorLink>
      <p className={styles.text}>{item.content}</p>
      <CommentActions item={item} viewer={viewer} />
      {item.author.id !== viewer.id && (
        <ReportForm
          key={item.commentId}
          targetType="comment"
          targetId={item.commentId}
        />
      )}
    </article>
  );
}

/** Displays accessible threads with one reply level and a separate root draft. */
export function Comments({
  postId,
  viewer,
}: {
  postId: number;
  viewer: Viewer;
}) {
  const query = useComments(postId);
  const unavailable =
    query.error instanceof ApiError && query.error.status === 503;
  const roots = new Map(
    query.data?.pages.flatMap((page) =>
      page.items.map((root) => [root.commentId, root] as const),
    ),
  );
  return (
    <section className={styles.thread} aria-label="Commentaires">
      <h2>Commentaires</h2>
      {query.isPending && (
        <LoadingState rows={1} label="Chargement des commentaires…" />
      )}
      {query.isError && !query.isFetchNextPageError && (
        <ErrorState
          message={
            unavailable
              ? 'Commentaires temporairement indisponibles (503).'
              : 'Impossible de charger les commentaires.'
          }
          onRetry={() => void query.refetch()}
        />
      )}
      {query.isSuccess && !roots.size && (
        <p>Aucun commentaire pour le moment.</p>
      )}
      <ol>
        {Array.from(roots.values(), (root) => (
          <li key={root.commentId}>
            <CommentRow viewer={viewer} item={root} />
            {root.replies.length > 0 && (
              <ol className={styles.replies}>
                {root.replies.map((reply) => (
                  <li key={reply.commentId}>
                    <CommentRow item={reply} viewer={viewer} />
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
      {unavailable && query.isFetchNextPageError ? (
        <ErrorState
          message="Suite des commentaires temporairement indisponible (503)."
          onRetry={() => void query.fetchNextPage({ cancelRefetch: false })}
        />
      ) : (
        <PageControl query={query} />
      )}
      {query.data && <CommentForm postId={postId} />}
    </section>
  );
}
