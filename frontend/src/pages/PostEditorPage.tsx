import type { Post } from '@2stagram/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { MediaPicker } from '../components/MediaPicker';
import { Button } from '../components/ui/Button';
import { ErrorState, LoadingState } from '../components/ui/States';
import styles from '../components/Posts.module.css';
import { usePostEditor } from '../hooks/usePostEditor';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { usePost, isUnavailable } from '../hooks/usePost';
import { getPublicationSettings } from '../services/post-service';

function Editor({
  post,
  refresh,
}: {
  post?: Post;
  refresh: () => Promise<Post | null | undefined>;
}) {
  const navigate = useNavigate();
  const settings = useQuery({
    queryKey: ['publication-settings'],
    queryFn: getPublicationSettings,
    retry: false,
  });
  const {
    form,
    submit,
    base,
    hasReplaced,
    hasReloaded,
    conflict,
    error,
    isSaving,
    resume,
  } = usePostEditor(post);
  const { errors } = form.formState;
  const file = form.watch('file');
  const caption = form.watch('caption');
  return (
    <form
      className={styles.panel}
      onSubmit={(event) => {
        if (!settings.isSuccess || conflict || isSaving) event.preventDefault();
        else void submit(event);
      }}
      noValidate
    >
      <h1>{post ? 'Modifier la publication' : 'Nouvelle publication'}</h1>
      <fieldset disabled={isSaving} className={styles.columns}>
        <MediaPicker
          rejectMultiple={() => {
            form.setValue('edits', undefined);
            form.setValue('file', undefined);
            form.setError('file', { message: 'Choisissez un seul média.' });
          }}
          post={base}
          file={file}
          error={errors.file?.message}
          edits={form.watch('edits')}
          choose={(value, edits) => {
            form.setValue('edits', edits);
            form.setValue('file', value, { shouldValidate: true });
          }}
        />
        <div className={styles.stack}>
          <label htmlFor="caption">
            <strong>Description</strong>
          </label>
          <textarea
            {...form.register('caption')}
            id="caption"
            rows={8}
            placeholder="Écrivez une description…"
            aria-describedby="count caption-error"
            aria-invalid={Boolean(errors.caption)}
          />
          <small id="count" className={styles.count}>
            {[...caption].length} / 2 200
          </small>
          <span
            id="caption-error"
            className={styles.error}
            role={errors.caption ? 'alert' : undefined}
          >
            {errors.caption?.message}
          </span>
          {settings.isPending ? (
            <LoadingState rows={1} />
          ) : settings.isError ? (
            <ErrorState
              message="Visibilité indisponible."
              onRetry={() => void settings.refetch()}
            />
          ) : (
            <div className={styles.visibility}>
              <strong>
                Visibilité ·{' '}
                {settings.data.postVisibility === 'public' ? 'Public' : 'Amis'}
              </strong>
              <Link to="/parametres">Modifier dans les paramètres</Link>
            </div>
          )}
          {hasReplaced && (
            <span role="status">Le nouveau média est déjà enregistré.</span>
          )}
          {hasReloaded && (
            <div role="status" className={styles.visibility}>
              <strong>Description actuelle</strong>
              <span className={styles.caption}>
                {base?.caption ?? 'Aucune description'}
              </span>
              Vérifiez votre saisie avant d’enregistrer.
            </div>
          )}
          {error && <ErrorState message={error} />}
          {conflict && (
            <Button
              variant="secondary"
              onClick={() =>
                void refresh().then((latest) => {
                  if (latest) resume(latest);
                })
              }
            >
              Recharger la version actuelle et garder ma saisie
            </Button>
          )}
          <div className={styles.row}>
            <Button
              variant="secondary"
              onClick={() =>
                void navigate(post ? '/publications/' + post.id : '/')
              }
            >
              Annuler
            </Button>
            <Button
              type="submit"
              disabled={!settings.isSuccess || conflict}
              loading={isSaving}
            >
              {post ? 'Enregistrer' : 'Publier'}
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}

/** Guards editing by ownership and starts a fresh draft on route changes. */
export function PostEditorPage() {
  const { query, isEditing, isInvalid } = usePost();
  const { data: user, isPending } = useCurrentUser();
  const post = query.data;
  if (isEditing && (isInvalid || post === null || isUnavailable(query.error)))
    return <ErrorState message="Cette publication est indisponible." />;
  if (isEditing && !post && query.isError)
    return (
      <ErrorState
        message="Chargement impossible."
        onRetry={() => void query.refetch()}
      />
    );
  if (isPending || (isEditing && !post)) return <LoadingState />;
  if (!user || post?.media === null || (post && user.id !== post.userId))
    return <ErrorState message="Modification non autorisée." />;
  return (
    <>
      {query.isError && (
        <ErrorState
          message="Impossible de récupérer la dernière version."
          onRetry={() => void query.refetch()}
        />
      )}
      <Editor
        key={post?.id ?? 'new'}
        post={post ?? undefined}
        refresh={async () => {
          const result = await query.refetch();
          return result.isSuccess && result.data?.media
            ? result.data
            : undefined;
        }}
      />
    </>
  );
}
