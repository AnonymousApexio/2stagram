import { useId, useRef } from 'react';
import { editCommentSchema, type CommentView } from '@2stagram/shared';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useCommentAction } from '../hooks/useComments';
import { Button } from './ui/Button';
import styles from './Comments.module.css';

interface Props {
  postId: number;
  parentId?: number;
  original?: CommentView;
  close?: () => void;
}

/** Preserves the content and key for retries within the same draft. */
export function CommentForm({ postId, parentId, original, close }: Props) {
  const id = useId();
  const attempt = useRef<{ content: string; key: string } | null>(null);
  const form = useForm({
    resolver: zodResolver(editCommentSchema),
    defaultValues: { content: original?.content ?? '' },
  });
  const { pending, run, error, saved, reset } = useCommentAction(postId);
  const label = original
    ? 'Modifier le commentaire'
    : parentId
      ? 'Votre réponse'
      : 'Ajouter un commentaire';
  const invalid = Boolean(form.formState.errors.content);
  function submit({ content }: { content: string }) {
    const done = () => {
      form.reset();
      close?.();
    };
    if (original) {
      run({ kind: 'edit', id: original.commentId, content }, done);
      return;
    }
    if (attempt.current?.content !== content)
      attempt.current = { content, key: crypto.randomUUID() };
    run(
      { kind: 'add', body: { content, parentId }, key: attempt.current.key },
      () => {
        attempt.current = null;
        done();
      },
    );
  }
  return (
    <form
      className={styles.form}
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
      noValidate
    >
      <label htmlFor={id}>{label}</label>
      <textarea
        {...form.register('content', {
          onChange: () => {
            if (saved || error) reset();
          },
        })}
        id={id}
        rows={2}
        placeholder={label + '…'}
        readOnly={pending}
        aria-invalid={invalid}
        aria-describedby={id + '-info'}
      />
      <div className={styles.actions}>
        {close && (
          <Button disabled={pending} variant="secondary" onClick={close}>
            Annuler
          </Button>
        )}
        <Button type="submit" loading={pending}>
          {original ? 'Enregistrer' : 'Envoyer'}
        </Button>
      </div>
      <div id={id + '-info'}>
        {invalid ? (
          <p role="alert">Saisissez un texte de 1 à 2 200 caractères.</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : (
          saved &&
          !form.formState.isDirty && <p role="status">Commentaire envoyé.</p>
        )}
      </div>
    </form>
  );
}
