import { useNavigate } from 'react-router';
import { Button } from '../components/ui/Button';
import { PageLayout } from '../components/ui/PageLayout';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useLogout } from '../hooks/useAuthActions';

/**
 * Temporary home, replaced by the feed in wave 2. It already greets the
 * signed-in member and offers the logout of #64.
 */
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
    <PageLayout title="Accueil">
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
    </PageLayout>
  );
}
