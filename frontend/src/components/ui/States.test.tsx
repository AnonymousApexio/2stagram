import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageLayout } from './PageLayout';
import { EmptyState, ErrorState, LoadingState } from './States';

afterEach(cleanup);

describe('LoadingState', () => {
  it('should_announce_loading_and_draw_the_requested_rows', () => {
    const { container } = render(<LoadingState rows={5} />);
    expect(screen.getByRole('status').textContent).toContain('Chargement…');
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(5);
  });
});

describe('EmptyState', () => {
  it('should_show_the_message_and_the_action_when_the_list_is_empty', () => {
    render(
      <EmptyState
        message="Aucune publication pour l’instant."
        action={<a href="/nouvelle-publication">Publier</a>}
      />,
    );
    expect(
      screen.getByText('Aucune publication pour l’instant.'),
    ).toBeDefined();
    expect(screen.getByRole('link', { name: 'Publier' })).toBeDefined();
  });
});

describe('ErrorState', () => {
  it('should_retry_when_the_retry_button_is_clicked', () => {
    const onRetry = vi.fn();
    render(
      <ErrorState message="Le fil n’a pas pu être chargé." onRetry={onRetry} />,
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'Le fil n’a pas pu être chargé.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('should_hide_the_retry_button_when_no_retry_is_possible', () => {
    render(<ErrorState message="Publication indisponible." />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('PageLayout', () => {
  it('should_render_a_single_main_landmark_with_the_page_title', () => {
    render(
      <PageLayout title="Connexion" width="narrow">
        <p>Contenu</p>
      </PageLayout>,
    );
    expect(screen.getByRole('main')).toBeDefined();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Connexion' }),
    ).toBeDefined();
  });
});
