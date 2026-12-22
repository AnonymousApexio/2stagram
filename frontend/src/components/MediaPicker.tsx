import { useId, useCallback, useRef } from 'react';
import { PhotoEditor, EditedPhoto } from './PhotoEditor';
import type { PhotoEdits, Post } from '@2stagram/shared';
import { mediaTypes } from './post-draft';
import { Button } from './ui/Button';
import { PostMedia } from './PostCard';
import styles from './Posts.module.css';

interface Props {
  file?: File;
  post?: Post;
  error?: string;
  edits?: PhotoEdits;
  choose: (file?: File, edits?: PhotoEdits) => void;
  rejectMultiple: () => void;
}

function Preview({ file }: { file: File }) {
  const source = useRef('');
  const attach = useCallback(
    (element: HTMLImageElement | HTMLVideoElement | null) => {
      if (element) {
        source.current = URL.createObjectURL(file);
        element.src = source.current;
      } else {
        URL.revokeObjectURL(source.current);
      }
    },
    [file],
  );
  return file.type === 'video/mp4' ? (
    <video
      controls
      preload="metadata"
      aria-label="Aperçu du média"
      className={styles.media}
      ref={attach}
    />
  ) : (
    <img alt="Aperçu du média" className={styles.media} ref={attach} />
  );
}

/** Single-file keyboard picker with a drop target and a disposable preview. */
export function MediaPicker({
  file,
  edits,
  post,
  error,
  choose,
  rejectMultiple,
}: Props) {
  const id = useId();
  return (
    <div className={styles.stack}>
      {file && !error ? (
        edits ? (
          <EditedPhoto file={file} edits={edits} />
        ) : (
          <Preview file={file} />
        )
      ) : (
        post && (
          <PostMedia
            key={post.version}
            url={post.media.url}
            isVideo={post.media.mimeType === 'video/mp4'}
            label="Média actuel"
          />
        )
      )}
      <label
        className={styles.picker}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (event.currentTarget.querySelector('input')?.matches(':disabled'))
            return;
          const files = event.dataTransfer.files;
          if (files.length > 1) rejectMultiple();
          else if (files[0]) choose(files[0]);
        }}
      >
        <strong>
          {file || post
            ? 'Remplacer le média'
            : 'Glissez un média ou parcourez vos fichiers'}
        </strong>
        <small>JPEG, PNG, WebP, GIF ou MP4 · 25 Mio maximum</small>
        <input
          type="file"
          aria-label="Média"
          accept={mediaTypes.join(',')}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? id : undefined}
          onChange={(event) => {
            const selected = event.target.files?.[0];
            if (selected) choose(selected);
            event.target.value = '';
          }}
        />
      </label>
      {file && (
        <>
          <span>{file.name}</span>
          <Button variant="secondary" onClick={() => choose()}>
            Retirer la sélection
          </Button>
        </>
      )}
      {!error &&
        (file || post) &&
        ['image/png', 'image/jpeg', 'image/webp'].includes(
          file?.type ?? post?.media.mimeType ?? '',
        ) && (
          <PhotoEditor
            file={file}
            id={post?.id}
            initial={edits}
            apply={choose}
          />
        )}
      {error && (
        <span id={id} role="alert" className={styles.error}>
          {error}
        </span>
      )}
    </div>
  );
}
