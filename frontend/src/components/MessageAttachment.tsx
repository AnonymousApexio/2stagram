import { useCallback, useId, useState, useRef, useEffect } from 'react';
import { mediaTypes, schema } from './post-draft';
import { Button } from './ui/Button';
import styles from './MessageComposer.module.css';

function Preview({ file }: { file: File }) {
  const [failed, setFailed] = useState<File>();
  const attach = useCallback(
    (node: HTMLImageElement | HTMLVideoElement | null) => {
      if (!node) return;
      const url = URL.createObjectURL(file);
      node.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file],
  );
  if (failed === file)
    return <p role="alert">Aperçu indisponible. Vérifiez le fichier.</p>;
  return file.type === 'video/mp4' ? (
    <video
      className={styles.media}
      controls
      preload="metadata"
      aria-label="Aperçu de la vidéo"
      onError={() => setFailed(file)}
      ref={attach}
    />
  ) : (
    <img
      className={styles.media}
      alt="Aperçu de l’image"
      onError={() => setFailed(file)}
      ref={attach}
    />
  );
}

const allowed = schema.shape.file
  .unwrap()
  .refine(
    (file) => !/[.]svgz?$/i.test(file.name.trim()),
    'Le format SVG est interdit.',
  );

/** Validates a single local selection and releases its preview on removal. */
export function AttachmentPicker({
  file,
  disabled,
  choose,
}: {
  file?: File;
  disabled: boolean;
  choose: (file?: File) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!file && input.current) input.current.value = '';
  }, [file]);
  const [error, setError] = useState<string>();
  return (
    <div className={styles.picker}>
      <label htmlFor={id}>Pièce jointe</label>
      <small id={id + '-hint'}>
        Un texte ou un fichier seul. JPEG, PNG, WebP, GIF ou MP4, 25 Mio
        maximum.
      </small>
      <input
        type="file"
        ref={input}
        id={id}
        disabled={disabled}
        accept={mediaTypes.join(',')}
        aria-invalid={!!error}
        aria-describedby={id + '-hint' + (error ? ' ' + id + '-error' : '')}
        onChange={(event) => {
          const files = event.currentTarget.files;
          if (!files?.length) return;
          const result = allowed.safeParse(files[0]);
          const problem =
            files.length !== 1
              ? 'Choisissez un seul fichier.'
              : result.error?.issues[0]?.message;
          if (problem) event.currentTarget.value = '';
          setError(problem);
          choose(problem ? undefined : result.data);
        }}
      />
      {error && (
        <p role="alert" id={id + '-error'}>
          {error}
        </p>
      )}
      {file && (
        <>
          <span role="status">{file.name}</span>
          <Preview file={file} />
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={() => choose()}
          >
            Retirer la pièce jointe
          </Button>
        </>
      )}
    </div>
  );
}

/** Displays a validated server attachment with a neutral fallback on denial. */
export function AttachedMedia({ url, video }: { url: string; video: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p role="status">Pièce jointe indisponible.</p>;
  const props = {
    src: url,
    className: styles.media,
    onError: () => setFailed(true),
  };
  return video ? (
    <video {...props} aria-label="Vidéo jointe" controls preload="metadata" />
  ) : (
    <img {...props} alt="Image jointe" loading="lazy" />
  );
}
