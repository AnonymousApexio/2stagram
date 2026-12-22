# Frontend

Application React + Vite en TypeScript strict (React Router, TanStack Query,
CSS Modules et Socket.IO client). Lire `AGENTS.md` (racine et `frontend/AGENTS.md`)
avant toute modification.

Depuis la racine : `npm ci`, `npm run setup`, puis `npm run dev:frontend`.
Tests : `npm test -w @2stagram/frontend`. Build : `npm run build`.
Contrôle navigateur (`360`, `768` et `1280` px) : `npm run test:smoke` après
`npm exec --no -- playwright install chromium`.

## Organisation

- `src/pages/` : écrans de l'application (connexion, inscription, récupération
  de mot de passe, fil d'accueil, publication et retouche photo, détail et
  commentaires, tendances et recherche, profil et paramètres, amis, notifications,
  messagerie privée et groupes, modération).
- `src/components/` : composants réutilisables (éditeur photo, cartes de
  publications, commentaires, notifications, messagerie, garde de session).
- `src/services/` et `src/hooks/` : appels API validés avec `@2stagram/shared`,
  synchronisation temps réel Socket.IO et hooks de requêtes.
- `src/styles/` : variables et charte graphique CSS.
