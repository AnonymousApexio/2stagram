import type { ReactNode } from 'react';
import styles from './PageLayout.module.css';

/** Props of {@link PageLayout}. */
export interface PageLayoutProps {
  /** Page title, rendered as the single `h1` of the page. */
  title?: string;
  /** `narrow` centres a form-sized column (login, sign-up). */
  width?: 'default' | 'narrow';
  children: ReactNode;
}

/** Main landmark with the charter page padding and a fluid max width. */
export function PageLayout({
  title,
  width = 'default',
  children,
}: PageLayoutProps) {
  return (
    <main
      className={`${styles.page} ${width === 'narrow' ? styles.narrow : styles.default}`}
    >
      {title && <h1 className={styles.title}>{title}</h1>}
      {children}
    </main>
  );
}
