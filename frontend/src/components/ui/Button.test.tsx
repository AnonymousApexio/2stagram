import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './Button';

afterEach(cleanup);

describe('Button', () => {
  it('should_not_submit_a_form_when_type_is_not_given', () => {
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent)}>
        <Button>Annuler</Button>
      </form>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('should_submit_the_form_when_type_is_submit', () => {
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent)}>
        <Button type="submit">Publier</Button>
      </form>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Publier' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('should_block_clicks_and_show_the_loading_label_when_loading', () => {
    const onClick = vi.fn();
    render(
      <Button loading loadingLabel="Connexion…" onClick={onClick}>
        Se connecter
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Connexion…' });
    fireEvent.click(button);
    expect(button).toHaveProperty('disabled', true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('should_use_the_default_sending_label_when_none_is_given', () => {
    render(<Button loading>Publier</Button>);
    expect(screen.getByRole('button', { name: 'Envoi…' })).toBeDefined();
  });

  it('should_stay_disabled_when_disabled_without_loading', () => {
    render(<Button disabled>Envoyer</Button>);
    const button = screen.getByRole('button', { name: 'Envoyer' });
    expect(button).toHaveProperty('disabled', true);
    expect(button.hasAttribute('aria-busy')).toBe(false);
  });
});
