import { Link } from 'react-router';
import { PageLayout } from '../components/ui/PageLayout';
import { EmptyState } from '../components/ui/States';

/** 404 page (annexes p. 14): unknown address, with a way back home. */
export function NotFoundPage() {
  return (
    <PageLayout title="Page introuvable" width="narrow">
      <EmptyState
        message="Cette page n’existe pas ou n’est plus disponible."
        action={<Link to="/">Retour à l’accueil</Link>}
      />
    </PageLayout>
  );
}
