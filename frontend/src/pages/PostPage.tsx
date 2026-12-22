import { FrameCaption } from '../components/FrameCaption';
import { ReportForm } from '../components/ReportForm';
import { SavePost } from '../components/SavePost';
import { ReshareButton } from '../components/ReshareButton';
import shareStyles from '../components/Reshare.module.css';
import { Comments } from '../components/Comments';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FeedPost } from '@2stagram/shared';
import { PostVotes } from '../components/PostVotes';
import { PostCard } from '../components/PostCard';
import { Button } from '../components/ui/Button';
import { ErrorState, LoadingState } from '../components/ui/States';
import styles from '../components/Posts.module.css';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { feedKey, forgetPost, isUnavailable, usePost } from '../hooks/usePost';
import { deletePost } from '../services/post-service';
import { ApiError } from '../services/api-client';

function AuthorActions({ post }: { post: FeedPost }) {
  const [version, setVersion] = useState<number>();
  const client = useQueryClient();
  const navigate = useNavigate();
  const removal = useMutation({
    mutationFn: (expected: number) => deletePost(post.id, expected),
    onSuccess: async () => {
      await forgetPost(client, post.id);
      await client.invalidateQueries({ queryKey: feedKey });
    },
    onError: async (error) => {
      if (isUnavailable(error)) await forgetPost(client, post.id);
    },
  });
  if (isUnavailable(removal.error))
    return <ErrorState message="Cette publication est indisponible." />;
  if (version === undefined)
    return (
      <div className={styles.row}>
        {post.media === null && <FrameCaption post={post} />}
        {post.media && (
          <Link to={'/publications/' + post.id + '/modifier'}>Modifier</Link>
        )}
        <Button variant="danger" onClick={() => setVersion(post.version)}>
          {post.media ? 'Supprimer' : 'Retirer mon repartage'}
        </Button>
      </div>
    );
  const conflict =
    removal.error instanceof ApiError && removal.error.status === 412;
  return (
    <div className={styles.stack}>
      <strong>
        {post.media
          ? 'Supprimer définitivement cette publication ?'
          : 'Retirer ce repartage ?'}
      </strong>
      {removal.isError && (
        <ErrorState
          message={
            conflict
              ? 'Publication modifiée ailleurs. Actualisez avant de confirmer à nouveau.'
              : 'Suppression impossible. Réessayez.'
          }
        />
      )}
      <div className={styles.row}>
        <Button
          variant="secondary"
          disabled={removal.isPending}
          onClick={() => {
            removal.reset();
            setVersion(undefined);
          }}
        >
          Annuler
        </Button>
        {conflict ? (
          <Button
            onClick={() => {
              void client.invalidateQueries({
                queryKey: ['posts', 'detail', post.id],
              });
              removal.reset();
              setVersion(undefined);
            }}
          >
            Actualiser
          </Button>
        ) : (
          <Button
            variant="danger"
            loading={removal.isPending}
            loadingLabel="Suppression…"
            onClick={() =>
              removal.mutate(version, {
                onSuccess: () => void navigate('/', { replace: true }),
              })
            }
          >
            Confirmer la suppression
          </Button>
        )}
      </div>
    </div>
  );
}

/** Displays a single accessible post and owner-only management actions. */
export function PostPage() {
  const { query, isInvalid } = usePost();
  const { data: user } = useCurrentUser();
  const post = query.data;
  return (
    <div className={styles.detailPage}>
      <section className={styles.stack}>
        <h1>Publication</h1>
        {isInvalid || post === null ? (
          <ErrorState message="Cette publication est indisponible." />
        ) : query.isError ? (
          <ErrorState
            message="Impossible de charger la publication."
            onRetry={() => void query.refetch()}
          />
        ) : !post ? (
          <LoadingState />
        ) : (
          <>
            <PostCard post={post} isDetail>
              <div className={shareStyles.toolbar}>
                {post.media && (
                  <PostVotes key={post.id} postId={post.id} detail />
                )}
                <SavePost key={'save-' + post.id} post={post} />
                <ReshareButton key={'share-' + post.id} post={post} />
              </div>
              {user && user.id !== post.userId && (
                <ReportForm
                  key={'report-' + user.id + '-' + post.id}
                  targetType="post"
                  targetId={post.id}
                />
              )}
              {user?.id === post.userId && (
                <AuthorActions key={post.id} post={post} />
              )}
              {user && post.media && (
                <Comments
                  key={post.id + '-' + user.id}
                  postId={post.id}
                  viewer={user}
                />
              )}
            </PostCard>
          </>
        )}
        <Link to="/">Retour au fil</Link>
      </section>
    </div>
  );
}
