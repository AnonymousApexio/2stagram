import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { FeedPost, Reshare } from '@2stagram/shared';
import { PostMedia } from '../components/PostCard';
import { AuthorLink } from '../components/AuthorLink';
import { Button } from '../components/ui/Button';
import { forgetPost, isUnavailable } from '../hooks/usePost';
import { deletePost } from '../services/post-service';
import styles from '../components/Posts.module.css';

function Frame({ post }: { post: Reshare }) {
  const [version, setVersion] = useState<number>();
  const client = useQueryClient();
  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['posts'] }),
      client.invalidateQueries({ queryKey: ['profile'] }),
    ]);
  }
  const remove = useMutation({
    mutationKey: ['withdraw', post.id],
    retry: false,
    networkMode: 'always',
    mutationFn: (expected: number) => deletePost(post.id, expected),
    onSuccess: async () => {
      await forgetPost(client, post.id);
      await refresh();
    },
    onError: async (error) => {
      setVersion(undefined);
      if (isUnavailable(error)) await forgetPost(client, post.id);
      await refresh();
    },
  });
  if (isUnavailable(remove.error))
    return <p role="alert">Repartage indisponible.</p>;
  const root = post.root;
  return (
    <article className={styles.card}>
      <div className={styles.row}>
        <time dateTime={post.publishedAt}>
          Repartagé le {new Date(post.publishedAt).toLocaleDateString('fr-FR')}
        </time>
        {version === undefined ? (
          <Button
            variant="secondary"
            disabled={remove.isPending}
            onClick={() => {
              remove.reset();
              setVersion(post.version);
            }}
          >
            Supprimer le repartage
          </Button>
        ) : (
          <>
            <Button
              variant="secondary"
              disabled={remove.isPending}
              onClick={() => setVersion(undefined)}
            >
              Annuler
            </Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                if (!client.isMutating({ mutationKey: ['withdraw', post.id] }))
                  remove.mutate(version);
              }}
            >
              Confirmer la suppression
            </Button>
          </>
        )}
      </div>
      {remove.isError && (
        <p role="alert">Suppression non confirmée. Vérifiez le repartage.</p>
      )}
      {post.caption && <p className={styles.caption}>{post.caption}</p>}
      {root ? (
        <>
          <AuthorLink username={root.author.username}>
            <strong>{root.author.username}</strong>
          </AuthorLink>
          {root.media.mimeType === 'video/mp4' && (
            <PostMedia
              url={root.media.url}
              label={'Publication de ' + root.author.username}
              isVideo
            />
          )}
          <Link
            className={styles.original}
            aria-label="Voir la publication d’origine"
            to={'/publications/' + root.id}
          >
            {root.media.mimeType === 'image/webp' && (
              <PostMedia
                url={root.media.url}
                label={'Publication de ' + root.author.username}
                isVideo={false}
              />
            )}
            {root.caption && <span>{root.caption}</span>}Voir la publication
            d’origine
          </Link>
        </>
      ) : (
        <p>Publication indisponible</p>
      )}
    </article>
  );
}
/** Displays only the server-authorized originals of this viewer's reshares. */
export function MyReshares({ posts }: { posts: FeedPost[] }) {
  return (
    <div className={styles.center}>
      {posts.map(
        (post) => post.media === null && <Frame key={post.id} post={post} />,
      )}
    </div>
  );
}
