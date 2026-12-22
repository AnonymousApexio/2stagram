import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { captionSchema, type Reshare } from '@2stagram/shared';
import { z } from 'zod';
import { editFrame } from '../services/collections';
import { forgetPost } from '../hooks/usePost';
import { ApiError } from '../services/api-client';
import { TextField } from './ui/TextField';
import { Button } from './ui/Button';
import styles from './Posts.module.css';

export const captionForm = z.object({
  caption: z
    .string()
    .trim()
    .refine(
      (value) => !value || captionSchema.safeParse(value).success,
      'La légende ne peut pas dépasser 2 200 caractères.',
    ),
});
export const captionLabel = 'Légende du repartage (facultatif)';

/** Edits an owned reshare against the version captured on opening. */
export function FrameCaption({ post }: { post: Reshare }) {
  const [base, setBase] = useState<Reshare>();
  const client = useQueryClient();
  const form = useForm({
    resolver: zodResolver(captionForm),
    defaultValues: { caption: '' },
  });
  const edit = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: (caption: string) => editFrame(base ?? post, caption || null),
    onSuccess: async (result) => {
      client.setQueryData(['posts', 'detail', post.id], result);
      setBase(undefined);
      await client.invalidateQueries({ queryKey: ['posts', 'feed'] });
      await client.invalidateQueries({ queryKey: ['profile'] });
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 404)
        await forgetPost(client, post.id);
    },
  });
  if (!base)
    return (
      <Button
        variant="secondary"
        onClick={() => {
          edit.reset();
          setBase(post);
          form.reset({ caption: post.caption ?? '' });
        }}
      >
        Modifier la légende
      </Button>
    );
  const stale = edit.error instanceof ApiError && edit.error.status === 412;
  return (
    <form
      className={styles.stack}
      onSubmit={(event) =>
        void form.handleSubmit(({ caption }) => {
          if (!edit.isPending && !stale) edit.mutate(caption);
        })(event)
      }
    >
      <TextField
        label={captionLabel}
        {...form.register('caption')}
        error={form.formState.errors.caption?.message}
        readOnly={edit.isPending}
      />
      {edit.isError && (
        <p role="alert">
          {stale
            ? 'Repartage modifié ailleurs. Actualisez avant de réessayer.'
            : 'Modification impossible. Réessayez.'}
        </p>
      )}
      <div className={styles.row}>
        <Button
          variant="secondary"
          disabled={edit.isPending}
          onClick={() => setBase(undefined)}
        >
          Annuler
        </Button>
        {stale ? (
          <Button
            onClick={() => {
              setBase(undefined);
              void client.invalidateQueries({
                queryKey: ['posts', 'detail', post.id],
              });
            }}
          >
            Actualiser
          </Button>
        ) : (
          <Button type="submit" disabled={edit.isPending}>
            Valider la légende
          </Button>
        )}
      </div>
    </form>
  );
}
