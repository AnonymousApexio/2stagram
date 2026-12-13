import { useId, type ComponentPropsWithRef } from 'react';
import styles from './TextField.module.css';

/** Props of {@link TextField}; every native input prop is forwarded. */
export interface TextFieldProps extends ComponentPropsWithRef<'input'> {
  /** Visible label, always associated with the input. */
  label: string;
  /** Help text under the field, replaced by {@link error} when present. */
  hint?: string;
  /** One sentence telling the user how to fix the value (charter p. 2). */
  error?: string;
}

/**
 * Labelled charter field. The error is shown under the input, linked with
 * `aria-describedby`, and never clears what the user typed. The `ref` prop is
 * forwarded so the field works with react-hook-form `register`.
 */
export function TextField({
  label,
  hint,
  error,
  id,
  className,
  ...inputProps
}: TextFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;
  const message = error ?? hint;
  return (
    <div className={[styles.field, className].filter(Boolean).join(' ')}>
      <label className={styles.label} htmlFor={inputId}>
        {label}
      </label>
      <input
        {...inputProps}
        id={inputId}
        className={styles.input}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
      />
      {message && (
        <p id={messageId} className={error ? styles.error : styles.hint}>
          {message}
        </p>
      )}
    </div>
  );
}
