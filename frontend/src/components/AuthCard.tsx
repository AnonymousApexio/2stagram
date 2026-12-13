import type { ReactNode } from 'react';
import { PageLayout } from './ui/PageLayout';
import styles from './AuthCard.module.css';

/** Props of {@link AuthCard}. */
export interface AuthCardProps {
  /** Page title under the logo; without it the logo is the page title. */
  title?: string;
  /** Short muted sentence under the title. */
  subtitle?: string;
  /** Links under the form, such as « Pas de compte ? S'inscrire ». */
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * White centred card of the login and sign-up screens (mockups p. 1-2).
 * Forms sit on white: on the grey page the charter's red and grey texts
 * would fall under the 4.5 contrast ratio.
 */
export function AuthCard({ title, subtitle, footer, children }: AuthCardProps) {
  return (
    <PageLayout width="narrow">
      <section className={styles.card}>
        {title ? (
          <>
            <p className={styles.logo}>2stagram</p>
            <h1 className={styles.title}>{title}</h1>
          </>
        ) : (
          <h1 className={styles.logo}>2stagram</h1>
        )}
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        {children}
        {footer && <div className={styles.footer}>{footer}</div>}
      </section>
    </PageLayout>
  );
}
