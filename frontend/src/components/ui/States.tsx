import type { ReactNode } from 'react';
import { Button } from './Button';
import styles from './States.module.css';

/** Props of {@link LoadingState}. */
export interface LoadingStateProps {
  /** Number of skeleton rows drawn for a list. */
  rows?: number;
  /** Text announced to screen readers. */
  label?: string;
}

/** Skeleton shown while a list loads (charter p. 2), announced politely. */
export function LoadingState({
  rows = 3,
  label = 'Chargement…',
}: LoadingStateProps) {
  return (
    <div className={styles.loading} role="status">
      <span className={styles.visuallyHidden}>{label}</span>
      {[...Array(rows).keys()].map((index) => (
        <div key={index} className={styles.skeleton} aria-hidden="true" />
      ))}
    </div>
  );
}

/** Props of {@link EmptyState}. */
export interface EmptyStateProps {
  /** Short sentence explaining why the list is empty. */
  message: string;
  /** Optional action helping the user fill the list. */
  action?: ReactNode;
}

/** Message and optional action shown when a list has no item. */
export function EmptyState({ message, action }: EmptyStateProps) {
  return (
    <div className={styles.box}>
      <p className={styles.message}>{message}</p>
      {action}
    </div>
  );
}

/** Props of {@link ErrorState}. */
export interface ErrorStateProps {
  /** What went wrong, in one sentence. */
  message: string;
  /** Retries the failed request; hides the button when absent. */
  onRetry?: () => void;
}

/** Error box with a retry button, announced as an alert. */
export function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <div className={`${styles.box} ${styles.error}`} role="alert">
      <p className={styles.message}>{message}</p>
      {onRetry && (
        <Button variant="secondary" size="small" onClick={onRetry}>
          Réessayer
        </Button>
      )}
    </div>
  );
}
