import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Post } from '@2stagram/shared';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { schema, type Draft } from '../components/post-draft';
import {
  createPost,
  replaceMedia,
  updateCaption,
} from '../services/post-service';
import { ApiError } from '../services/api-client';
import { cachePost, forgetPost, isUnavailable } from './usePost';

function failureMessage(error: Error) {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 409:
        return 'Envoi en conflit. Vérifiez le fil avant de réessayer.';
      case 412:
        return 'Publication modifiée ailleurs. Vérifiez la dernière version avant de reprendre.';
      case 413:
        return 'Le fichier dépasse la limite autorisée.';
      case 415:
        return 'Format refusé. Choisissez un autre fichier.';
      case 429:
        return 'Trop de tentatives. Réessayez plus tard.';
    }
  }
  return 'Enregistrement impossible. Réessayez.';
}

/** Maintains an edit baseline independent of background query refreshes.
 * @param post - Original revision, omitted for a new publication.
 * @returns Form controls and save state for the current draft.
 */
export function usePostEditor(post?: Post) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [base, setBase] = useState(post);
  const [hasReplaced, setHasReplaced] = useState(false);
  const attempt = useRef<{
    file: File;
    caption: string;
    key: string;
    settings: string;
  } | null>(null);
  const form = useForm<Draft>({
    resolver: zodResolver(schema),
    defaultValues: { caption: post?.caption ?? '' },
  });
  const submitting = useRef(false);
  const [hasReloaded, setHasReloaded] = useState(false);
  const save = useMutation({
    onSettled: () => {
      submitting.current = false;
    },
    mutationFn: async ({ file, caption, edits }: Draft) => {
      const text = caption.trim();
      if (!base) {
        if (!file) throw new Error('Média manquant.');
        const settings = JSON.stringify(edits ?? null);
        if (
          attempt.current?.file !== file ||
          attempt.current.caption !== text ||
          attempt.current.settings !== settings
        ) {
          attempt.current = {
            file,
            settings,
            caption: text,
            key: crypto.randomUUID(),
          };
        }
        return createPost(file, text, attempt.current.key, edits);
      }
      let current = base;
      if (file) {
        current = await replaceMedia(base.id, base.version, file, edits);
        setBase(current);
        setHasReplaced(true);
        form.setValue('edits', undefined);
        form.setValue('file', undefined);
        await cachePost(client, current);
      }
      if ((current.caption ?? '') === text) return current;
      return updateCaption(current.id, current.version, text || null);
    },
    onSuccess: (result) => cachePost(client, result),
    onError: async (error) => {
      if (base && isUnavailable(error)) await forgetPost(client, base.id);
    },
  });
  const submit = (event: React.FormEvent<HTMLFormElement>) =>
    form.handleSubmit((draft) => {
      if (!base && !draft.file) {
        form.setError('file', { message: 'Choisissez un média.' });
        return;
      }
      if (
        submitting.current ||
        (save.error instanceof ApiError && save.error.status === 412)
      )
        return;
      submitting.current = true;
      save.mutate(draft, {
        onSuccess: (result) =>
          void navigate(base ? '/publications/' + result.id : '/', {
            replace: true,
          }),
      });
    })(event);
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  return {
    form,
    submit,
    base,
    hasReplaced,
    hasReloaded,
    conflict,
    isSaving: save.isPending,
    error: save.error && failureMessage(save.error),
    resume: (latest: Post) => {
      setBase(latest);
      setHasReloaded(true);
      save.reset();
      setHasReplaced(false);
    },
  };
}
