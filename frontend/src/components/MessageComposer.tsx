import { AttachmentPicker } from './MessageAttachment';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { sendMessageSchema } from '@2stagram/shared';
import { useMessageWrite } from '../hooks/useMessageWrite';
import { Button } from './ui/Button';
import styles from './MessageComposer.module.css';

/** Offers independent actions for sending text and acknowledging visible history. */
export function MessageComposer({
  viewer,
  id,
  bound,
}: {
  viewer: number;
  id: number;
  bound?: number;
}) {
  const field = useId();
  const [file, setFile] = useState<File>();
  const { run, pending, reading, failed, reset } = useMessageWrite(viewer, id);
  const form = useForm({
    resolver: zodResolver(sendMessageSchema),
    defaultValues: { body: '' },
  });
  const submit = form.handleSubmit((input) => run(input, () => form.reset()));
  const text = useWatch({ control: form.control, name: 'body' });
  function choose(next?: File) {
    reset();
    form.clearErrors();
    setFile(next);
  }
  const invalid = !!form.formState.errors.body;
  return (
    <div className={styles.controls}>
      {bound !== undefined && (
        <Button
          variant="secondary"
          disabled={pending}
          onClick={(event) => {
            if (event.detail <= 1) run(bound);
          }}
        >
          Marquer comme lu
        </Button>
      )}
      <form
        className={styles.form}
        onSubmit={(event) => {
          if (!file) return void submit(event);
          event.preventDefault();
          if (!text) run(file, () => setFile(undefined));
        }}
        noValidate
      >
        <label htmlFor={field}>Message</label>
        <textarea
          {...form.register('body')}
          id={field}
          rows={2}
          placeholder="Écrire un message…"
          readOnly={pending}
          disabled={!!file}
          aria-invalid={invalid}
          aria-describedby={field + '-status'}
        />
        <AttachmentPicker
          file={file}
          disabled={pending || !!text}
          choose={choose}
        />
        <Button
          type="submit"
          disabled={pending}
          loading={pending && !reading}
          onClick={(event) => {
            if (event.detail > 1) event.preventDefault();
          }}
        >
          Envoyer
        </Button>
      </form>
      <div id={field + '-status'}>
        {invalid ? (
          <p role="alert">Saisissez un message de 1 à 5 000 caractères.</p>
        ) : (
          failed && (
            <p role="alert">
              {reading
                ? 'Lecture non confirmée. Vérifiez la conversation.'
                : 'Envoi non confirmé. Vérifiez l’historique avant de renvoyer pour éviter un doublon.'}
            </p>
          )
        )}
      </div>
    </div>
  );
}
