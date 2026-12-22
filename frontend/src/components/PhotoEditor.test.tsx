import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { PhotoEditor, EditedPhoto } from './PhotoEditor';
import { MediaPicker } from './MediaPicker';
const choose = vi.fn();
function setup(type = 'image/png') {
  const file = new File(['source'], 'source.png', { type });
  render(<MediaPicker choose={choose} file={file} rejectMultiple={vi.fn()} />);
  return file;
}
beforeEach(() => {
  choose.mockReset();
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:source'),
    revokeObjectURL: vi.fn(),
  });

  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('should_keep_the_original_when_a_member_cancels_an_edit', () => {
  setup();
  fireEvent.click(screen.getByText('Retoucher'));
  fireEvent.click(screen.getByText('Sépia'));
  fireEvent.change(screen.getByLabelText('Contraste'), {
    target: { value: '34' },
  });
  fireEvent.click(screen.getByText('Revenir à l’original'));
  expect(screen.getByLabelText('Contraste')).toHaveProperty('value', '0');
  fireEvent.click(screen.getByText('Annuler'));
  expect(choose).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('should_disable_edits_for_videos_and_animated_formats', () => {
  setup('video/mp4');
  expect(screen.queryByText('Retoucher')).toBeNull();
});

vi.mock('react-easy-crop', () => ({
  default: ({
    onCropAreaChange,
  }: {
    onCropAreaChange: (value: object) => void;
  }) => (
    <button
      type="button"
      onClick={() => onCropAreaChange({ x: 5, y: 10, width: 60, height: 60 })}
    >
      Déplacer le cadre
    </button>
  ),
}));
it('should_send_only_bounded_parameters_when_the_photo_is_confirmed', () => {
  const file = setup();
  fireEvent.click(screen.getByText('Retoucher'));
  fireEvent.click(screen.getByLabelText('Rotation à gauche'));
  fireEvent.click(screen.getByText('Recadrer'));
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: String(4 / 3) },
  });
  fireEvent.change(screen.getByLabelText('Zoom'), { target: { value: '2' } });
  expect(screen.getByText('Appliquer')).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByText('Déplacer le cadre'));
  fireEvent.click(screen.getByText('Valider le cadre'));
  fireEvent.click(screen.getByText('Vif'));
  fireEvent.change(screen.getByLabelText('Luminosité'), {
    target: { value: '40' },
  });
  fireEvent.click(screen.getByText('Appliquer'));
  expect(choose).toHaveBeenCalledWith(file, {
    preset: 'vivid',
    rotation: 270,
    brightness: 40,
    contrast: 0,
    saturation: 0,
    crop: { x: 5, y: 10, width: 60, height: 60 },
  });
});
it('should_reload_the_existing_private_photo_when_editing', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockResolvedValueOnce({
      ok: true,
      blob: async () => new Blob(['img'], { type: 'image/webp' }),
    });
  vi.stubGlobal('fetch', fetch);
  render(<PhotoEditor id={2} apply={choose} />);
  fireEvent.click(screen.getByText('Retoucher'));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByText('Retoucher'));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByLabelText('Rotation à droite'));
  fireEvent.click(screen.getByText('Appliquer'));
  expect(choose).toHaveBeenCalledWith(
    expect.any(File),
    expect.objectContaining({ rotation: 90 }),
  );
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/posts/2/media',
    expect.objectContaining({ cache: 'no-store' }),
  );
});
it('should_draw_a_small_preview_using_the_rotated_crop', async () => {
  const canvasDescriptor = Object.getOwnPropertyDescriptor(
    HTMLCanvasElement.prototype,
    'getContext',
  );
  const drawImage = vi.fn();
  const context = {
    drawImage,
    scale: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
  };
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => context,
  });
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 800;
      naturalHeight = 400;
      onload?: () => void;
      set src(value: string) {
        if (value) queueMicrotask(() => this.onload?.());
      }
    },
  );
  try {
    const file = new File(['img'], 'test.png', { type: 'image/png' });
    render(
      <EditedPhoto
        file={file}
        edits={{
          rotation: 90,
          preset: 'cool',
          brightness: -10,
          contrast: 5,
          saturation: 10,
          crop: { x: 25, y: 0, width: 50, height: 100 },
        }}
      />,
    );
    const image = screen.getByRole('img');
    await vi.waitFor(() => expect(drawImage).toHaveBeenCalledOnce());
    expect(image).toHaveProperty('width', 200);
    expect(image).toHaveProperty('height', 800);
  } finally {
    if (canvasDescriptor)
      Object.defineProperty(
        HTMLCanvasElement.prototype,
        'getContext',
        canvasDescriptor,
      );
  }
});

it('should_restore_keyboard_focus_when_the_dialog_is_cancelled', async () => {
  setup();
  const button = screen.getByText('Retoucher');
  button.focus();
  fireEvent.click(button);
  const dialog = screen.getByRole('dialog');
  screen.getByText('Annuler').focus();
  fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));
  await vi.waitFor(() => expect(document.activeElement).toBe(button));
  expect(choose).not.toHaveBeenCalled();
});
