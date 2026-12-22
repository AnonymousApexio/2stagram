import type { ButtonHTMLAttributes } from 'react';
import styles from './Button.module.css';

/** Visual role of a button, as drawn in the charter (annexes p. 2). */
export type ButtonVariant = 'primary' | 'secondary' | 'danger';

/** Props of {@link Button}. */
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual role; `danger` is reserved for destructive actions. */
  variant?: ButtonVariant;
  /** `small` uses compact text while preserving the touch target. */
  size?: 'default' | 'small';
  /** While true the button is disabled and shows {@link loadingLabel}. */
  loading?: boolean;
  /** Text shown while sending, for example `Envoi…` or `Connexion…`. */
  loadingLabel?: string;
}

/**
 * Charter button. Defaults to `type="button"` so it never submits a form by
 * accident, and blocks double clicks while a request is in progress.
 */
export function Button({
  variant = 'primary',
  size = 'default',
  loading = false,
  loadingLabel = 'Envoi…',
  type = 'button',
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  const variantClass =
    variant === 'danger'
      ? styles.danger
      : variant === 'secondary'
        ? styles.secondary
        : styles.primary;
  const classes = [
    styles.button,
    variantClass,
    size === 'small' ? styles.small : undefined,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      {...rest}
      type={type}
      className={classes}
      disabled={disabled === true || loading}
      aria-busy={loading || undefined}
    >
      {loading ? loadingLabel : children}
    </button>
  );
}
