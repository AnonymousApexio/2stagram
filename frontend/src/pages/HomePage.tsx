import { FeedPage } from './FeedPage';
import { useNavigate } from 'react-router';
import { Button } from '../components/ui/Button';
import { PageLayout } from '../components/ui/PageLayout';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useLogout } from '../hooks/useAuthActions';

/** Member session controls and feed. */
export function HomePage() {
  const navigate = useNavigate();
  const { data: user } = useCurrentUser();
  const logoutMutation = useLogout();
  const onLogout = () => {
    logoutMutation.mutate(undefined, {
      onSettled: () => {
        void navigate('/connexion', { replace: true });
      },
    });
  };
  return (
    <PageLayout>
      {user && <p>Bonjour {user.username}.</p>}
      <div>
        <Button
          variant="secondary"
          onClick={onLogout}
          loading={logoutMutation.isPending}
          loadingLabel="Déconnexion…"
        >
          Se déconnecter
        </Button>
      </div>
      <FeedPage />
    </PageLayout>
  );
}
