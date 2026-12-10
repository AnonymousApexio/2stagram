import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TextField } from './TextField';

afterEach(cleanup);

describe('TextField', () => {
  it('should_associate_the_label_with_the_input', () => {
    render(<TextField label="Pseudo" />);
    expect(screen.getByLabelText('Pseudo').tagName).toBe('INPUT');
  });

  it('should_link_and_flag_the_error_when_error_is_given', () => {
    render(<TextField label="Pseudo" error="3 caractères minimum." />);
    const input = screen.getByLabelText('Pseudo');
    const message = screen.getByText('3 caractères minimum.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(message.id);
  });

  it('should_show_the_hint_when_there_is_no_error', () => {
    render(
      <TextField
        label="Adresse e-mail"
        hint="Obligatoire pour récupérer votre compte."
      />,
    );
    const input = screen.getByLabelText('Adresse e-mail');
    const hint = screen.getByText('Obligatoire pour récupérer votre compte.');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('should_replace_the_hint_with_the_error_when_both_are_given', () => {
    render(
      <TextField label="Pseudo" hint="Aide" error="Ce pseudo est pris." />,
    );
    expect(screen.queryByText('Aide')).toBeNull();
    expect(screen.getByText('Ce pseudo est pris.')).toBeDefined();
  });

  it('should_keep_the_typed_value_when_an_error_appears', () => {
    const { rerender } = render(<TextField label="Pseudo" />);
    const input = screen.getByLabelText('Pseudo');
    fireEvent.change(input, { target: { value: 'py' } });
    rerender(<TextField label="Pseudo" error="3 caractères minimum." />);
    expect(screen.getByLabelText('Pseudo')).toHaveProperty('value', 'py');
  });

  it('should_forward_the_ref_to_the_input', () => {
    const ref = createRef<HTMLInputElement>();
    render(<TextField label="Mot de passe" type="password" ref={ref} />);
    expect(ref.current).toBe(screen.getByLabelText('Mot de passe'));
  });
});
