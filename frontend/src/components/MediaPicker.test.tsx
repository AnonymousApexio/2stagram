import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { MediaPicker } from './MediaPicker';
import { schema } from './post-draft';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('should_accept_a_single_file_and_reject_multiple_drops', () => {
  const choose = vi.fn(),
    rejectMultiple = vi.fn();
  render(<MediaPicker choose={choose} rejectMultiple={rejectMultiple} />);
  const input = screen.getByLabelText('Média');
  const file = new File(['a'], 'photo', { type: 'image/png' });
  fireEvent.dragOver(input);
  fireEvent.drop(input, { dataTransfer: { files: [file, file] } });
  expect(rejectMultiple).toHaveBeenCalledOnce();
  fireEvent.drop(input, { dataTransfer: { files: [file] } });
  fireEvent.change(input, { target: { files: [file] } });
  expect(choose).toHaveBeenCalledTimes(2);
  expect(choose).toHaveBeenCalledWith(file);
  expect(schema.safeParse({ file, caption: '😎'.repeat(2200) }).success).toBe(
    true,
  );
  expect(schema.safeParse({ file, caption: 'a'.repeat(2201) }).success).toBe(
    false,
  );
});
it.each(['image/png', 'video/mp4'])(
  'should_release_preview_when_removing_%s',
  (type) => {
    const release = vi.fn(),
      choose = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:preview',
      revokeObjectURL: release,
    });
    const file = new File(['a'], 'file', { type });
    const view = render(
      <MediaPicker file={file} choose={choose} rejectMultiple={vi.fn()} />,
    );
    fireEvent.click(screen.getByText('Retirer la sélection'));
    expect(choose).toHaveBeenCalledWith();
    view.unmount();
    expect(release).toHaveBeenCalledWith('blob:preview');
  },
);
it('should_preserve_original_media_when_selection_is_invalid_or_locked', () => {
  const choose = vi.fn();
  const date = '2026-12-19T13:00:00.000Z';
  const view = render(
    <fieldset disabled>
      <MediaPicker
        post={{
          id: 1,
          userId: 2,
          author: { id: 2, username: 'Alice', avatarUrl: null },
          caption: null,
          publishedAt: date,
          updatedAt: date,
          version: 1,
          media: {
            url: '/original',
            mimeType: 'image/webp',
            width: 1,
            height: 1,
            size: 8,
          },
        }}
        error="Format refusé"
        choose={choose}
        rejectMultiple={vi.fn()}
      />
    </fieldset>,
  );
  expect(screen.getByAltText('Média actuel').getAttribute('src')).toBe(
    '/original',
  );
  expect(screen.getByRole('alert').textContent).toBe('Format refusé');
  fireEvent.drop(screen.getByLabelText('Média'), {
    dataTransfer: { files: [new File(['a'], 'photo')] },
  });
  view.rerender(<MediaPicker choose={choose} rejectMultiple={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Média'), { target: { files: [] } });
  fireEvent.drop(screen.getByLabelText('Média'), {
    dataTransfer: { files: [] },
  });
  expect(choose).not.toHaveBeenCalled();
});
