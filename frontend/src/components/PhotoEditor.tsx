import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Cropper, { type Area } from 'react-easy-crop';
import { photoEditsSchema, type PhotoEdits } from '@2stagram/shared';
import { Button } from './ui/Button';
import { loadEditablePhoto } from '../services/post-service';
import styles from './PhotoEditor.module.css';

const original: PhotoEdits = {
  rotation: 0,
  preset: 'original',
  brightness: 0,
  contrast: 0,
  saturation: 0,
};
const presets = [
  ['original', 'Original'],
  ['mono', 'Noir & blanc'],
  ['sepia', 'Sépia'],
  ['vivid', 'Vif'],
  ['cool', 'Froid'],
  ['warm', 'Chaud'],
] as const;
const levels = [
  ['brightness', 'Luminosité', (f: PhotoEdits) => f.brightness],
  ['contrast', 'Contraste', (f: PhotoEdits) => f.contrast],
  ['saturation', 'Saturation', (f: PhotoEdits) => f.saturation],
] as const;

function usePhoto(file: File) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const src = URL.createObjectURL(file);
    const image = new Image();
    image.onload = image.onerror = () => setUrl(src);
    image.src = src;
    return () => {
      image.onload = image.onerror = null;
      URL.revokeObjectURL(src);
    };
  }, [file]);
  return url;
}
function adjustments(options: PhotoEdits) {
  return (element: HTMLDivElement | null) => {
    if (!element) return;
    const { brightness, contrast, saturation } =
      photoEditsSchema.parse(options);
    element.style.setProperty('--brightness', String(1 + brightness / 100));
    element.style.setProperty('--contrast', String(1 + contrast / 100));
    element.style.setProperty('--saturation', String(1 + saturation / 100));
  };
}

/** Draws only a reduced preview; Sharp renders the original at publication time. */
export function EditedPhoto({
  file,
  edits,
}: {
  file: File;
  edits: PhotoEdits;
}) {
  const url = usePhoto(file);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const { rotation, crop } = edits;
  useEffect(() => {
    if (!url) return;
    const image = new Image();
    image.onerror = () => setFailed(true);
    image.onload = () => {
      const target = canvas.current;
      if (!target) return;
      const w = rotation % 180 ? image.naturalHeight : image.naturalWidth;
      const h = rotation % 180 ? image.naturalWidth : image.naturalHeight;
      const rect = crop ?? { x: 0, y: 0, width: 100, height: 100 };
      const scale = Math.min(
        1,
        1024 / Math.max((w * rect.width) / 100, (h * rect.height) / 100),
      );
      target.width = Math.max(1, Math.round(((w * rect.width) / 100) * scale));
      target.height = Math.max(
        1,
        Math.round(((h * rect.height) / 100) * scale),
      );
      const ctx = target.getContext('2d');
      if (!ctx) return;
      ctx.scale(scale, scale);
      ctx.translate(w * (0.5 - rect.x / 100), h * (0.5 - rect.y / 100));
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
    };
    image.src = url;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [url, rotation, crop]);
  return (
    <div
      ref={adjustments(edits)}
      data-filter={edits.preset}
      className={styles.preview}
    >
      {failed ? (
        <span role="alert">Image illisible.</span>
      ) : (
        <canvas
          role="img"
          aria-label="Aperçu de la photo"
          className={styles.photo}
          ref={canvas}
        />
      )}
    </div>
  );
}

interface Props {
  file: File;
  initial?: PhotoEdits;
  cancel: () => void;
  apply: (file: File, edits: PhotoEdits) => void;
}
function Editor({ file, initial, cancel, apply }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const url = usePhoto(file);
  const [options, setOptions] = useState(initial ?? original);
  const [cropping, setCropping] = useState(false);
  const [aspect, setAspect] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [area, setArea] = useState<Area>();
  useEffect(() => {
    const node = ref.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  function resetCrop() {
    setPosition({ x: 0, y: 0 });
    setZoom(1);
    setArea(undefined);
  }
  function rotate(by: number) {
    resetCrop();
    setOptions({
      ...options,
      rotation: photoEditsSchema.shape.rotation.parse(
        (options.rotation + by + 360) % 360,
      ),
      crop: undefined,
    });
  }
  function result() {
    return photoEditsSchema.parse({
      ...options,
      crop: cropping ? area : options.crop,
    });
  }
  return createPortal(
    <dialog
      className={styles.dialog}
      ref={ref}
      aria-label="Retoucher la photo"
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
    >
      <div className={styles.layout}>
        <section className={styles.stage}>
          <h2>Aperçu de l’image</h2>
          {cropping ? (
            <div
              className={styles.crop}
              data-filter={options.preset}
              ref={adjustments(options)}
            >
              <Cropper
                image={url}
                rotation={options.rotation}
                crop={position}
                zoom={zoom}
                aspect={aspect}
                onCropChange={setPosition}
                onZoomChange={setZoom}
                onCropAreaChange={setArea}
                classes={{ mediaClassName: styles.photo }}
                cropperProps={{ 'aria-label': 'Déplacer le cadre' }}
              />
            </div>
          ) : (
            <EditedPhoto file={file} edits={options} />
          )}
          <div className={styles.tools}>
            <Button
              variant="secondary"
              aria-label="Rotation à gauche"
              onClick={() => rotate(-90)}
            >
              ↶ Gauche
            </Button>
            <Button
              variant="secondary"
              aria-label="Rotation à droite"
              onClick={() => rotate(90)}
            >
              ↷ Droite
            </Button>
            <Button
              variant="secondary"
              aria-pressed={cropping}
              onClick={() => {
                if (cropping) setOptions(result());
                else resetCrop();
                setCropping(!cropping);
              }}
            >
              {cropping ? 'Valider le cadre' : 'Recadrer'}
            </Button>
          </div>
          {cropping && (
            <>
              <label>
                Format
                <select
                  value={aspect}
                  onChange={(event) => {
                    resetCrop();
                    setAspect(Number(event.target.value));
                  }}
                >
                  <option value={1}>Carré</option>
                  <option value={4 / 3}>Paysage 4/3</option>
                  <option value={3 / 4}>Portrait 3/4</option>
                  <option value={16 / 9}>Panoramique 16/9</option>
                </select>
              </label>
              <label>
                Zoom
                <input
                  type="range"
                  min="1"
                  max="3"
                  step="0.05"
                  value={zoom}
                  onChange={(event) => setZoom(event.target.valueAsNumber)}
                />
              </label>
              <small>
                Glissez la photo ou utilisez les flèches du clavier pour cadrer.
              </small>
            </>
          )}
        </section>
        <div className={styles.settings}>
          <h2>Filtres</h2>
          <div className={styles.filters}>
            {presets.map(([value, name]) => (
              <button
                key={value}
                type="button"
                aria-pressed={options.preset === value}
                data-filter={value}
                onClick={() => setOptions({ ...options, preset: value })}
              >
                {url && <img alt="" className={styles.photo} src={url} />}
                {name}
              </button>
            ))}
          </div>
          <h2>Réglages</h2>
          {levels.map(([field, name, value]) => (
            <label key={field}>
              {name}
              <input
                type="range"
                min="-100"
                max="100"
                aria-label={name}
                value={value(options)}
                onChange={(event) =>
                  setOptions({
                    ...options,
                    [field]: event.target.valueAsNumber,
                  })
                }
              />
              <span>{value(options)}</span>
            </label>
          ))}
          <div className={styles.tools}>
            <Button
              variant="secondary"
              onClick={() => {
                setOptions(original);
                setCropping(false);
                resetCrop();
              }}
            >
              Revenir à l’original
            </Button>
            <Button variant="secondary" onClick={cancel}>
              Annuler
            </Button>
            <Button
              disabled={cropping && !area}
              onClick={() => apply(file, result())}
            >
              Appliquer
            </Button>
          </div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

/** Opens the editor for a selection or an authenticated existing photo. */
export function PhotoEditor({
  file,
  id,
  initial,
  apply,
}: {
  file?: File;
  id?: number;
  initial?: PhotoEdits;
  apply: Props['apply'];
}) {
  const [source, setSource] = useState<File>();
  const trigger = useRef<HTMLButtonElement>(null);
  function closeEditor() {
    setSource(undefined);
    // Restore focus after React has unmounted the portal, including on Escape.
    requestAnimationFrame(() => trigger.current?.focus());
  }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  async function open() {
    setError(false);
    if (file) return setSource(file);
    if (!id) return;
    setLoading(true);
    try {
      setSource(await loadEditablePhoto(id));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <>
      <svg className={styles.definitions} aria-hidden="true">
        <defs>
          <filter id="photo-cool" colorInterpolationFilters="sRGB">
            <feColorMatrix values="0.88 0 0 0 0  0 1 0 0 0  0 0 1.14 0 0  0 0 0 1 0" />
          </filter>
          <filter id="photo-warm" colorInterpolationFilters="sRGB">
            <feColorMatrix values="1.14 0 0 0 0  0 1 0 0 0  0 0 0.88 0 0  0 0 0 1 0" />
          </filter>
        </defs>
      </svg>
      <Button
        variant="secondary"
        loading={loading}
        onClick={(event) => {
          trigger.current = event.currentTarget;
          void open();
        }}
      >
        Retoucher
      </Button>
      {error && (
        <span role="alert">Impossible d’ouvrir cette photo. Réessayez.</span>
      )}
      {source && (
        <Editor
          file={source}
          initial={initial}
          cancel={closeEditor}
          apply={(photo, edits) => {
            apply(photo, edits);
            closeEditor();
          }}
        />
      )}
    </>
  );
}
