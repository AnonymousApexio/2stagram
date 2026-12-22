import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { captionLabel, captionForm } from './FrameCaption';
import { TextField } from './ui/TextField';
import type { FeedPost } from '@2stagram/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { feedKey } from '../hooks/usePost';
import { ApiError } from '../services/api-client';
import { resharePost } from '../services/post-service';
import { Button } from './ui/Button';
import styles from './Reshare.module.css';

function explain(error: Error) {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'CSRF_REJECTED':
        return 'Session à vérifier. Rechargez la page.';
      case 'IDEMPOTENCY_CONFLICT':
        return 'Envoi en conflit. Vérifiez le fil avant de réessayer.';
    }
    switch (error.status) {
      case 403:
        return 'Vous ne pouvez pas repartager votre propre publication.';
      case 404:
        return 'La publication n’est plus disponible.';
      case 409:
        return 'Cette publication a déjà été repartagée.';
      case 422:
        return 'Seules les publications publiques peuvent être repartagées.';
    }
  }
  return 'Repartage impossible. Réessayez.';
}

/** Confirms one reshare, retaining its key if a response is interrupted. */
export function ReshareButton({ post }: { post: FeedPost }) {
  const { data: viewer } = useCurrentUser();
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const form = useForm({
    resolver: zodResolver(captionForm),
    defaultValues: { caption: '' },
  });
  const key = useRef<{ value: string; caption: string } | null>(null);
  const sending = useRef(false);
  const share = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: ({ value, caption }: { value: string; caption: string }) =>
      resharePost(post.id, value, caption),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: feedKey });
      await client.invalidateQueries({ queryKey: ['profile'] });
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  if (!viewer || viewer.id === post.userId) return null;
  if (
    post.media === null &&
    (!post.root ||
      !post.source ||
      viewer.id === post.root.userId ||
      viewer.id === post.source.author.id)
  )
    return null;
  if (share.isSuccess)
    return (
      <p role="status" className={styles.feedback}>
        Repartagé.{' '}
        <Link to={'/publications/' + share.data.postId}>
          Voir mon repartage
        </Link>
      </p>
    );
  function submit({ caption }: { caption: string }) {
    if (sending.current) return;
    sending.current = true;
    if (key.current?.caption !== caption)
      key.current = { value: crypto.randomUUID(), caption };
    share.mutate(key.current);
  }
  if (!confirming)
    return (
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setConfirming(true)}
      >
        <svg
          aria-hidden="true"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m3 9 4-4 4 4M7 5v10a3 3 0 0 0 3 3h2m9-3-4 4-4-4m4 4V9a3 3 0 0 0-3-3h-2" />
        </svg>
        Repartager
      </button>
    );
  return (
    <form
      onSubmit={(e) => void form.handleSubmit(submit)(e)}
      role="group"
      aria-label="Confirmer le repartage"
      className={styles.confirm}
    >
      <p>Repartager cette publication sur votre profil ?</p>
      <TextField
        label={captionLabel}
        {...form.register('caption')}
        readOnly={share.isPending}
        error={form.formState.errors.caption?.message}
      />
      {share.isError && <p role="alert">{explain(share.error)}</p>}
      <Button
        variant="secondary"
        disabled={share.isPending}
        onClick={() => {
          share.reset();
          setConfirming(false);
        }}
      >
        Annuler
      </Button>
      <Button type="submit" loading={share.isPending}>
        Confirmer le repartage
      </Button>
    </form>
  );
}
