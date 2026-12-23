---
title: Frontend
sidebar_label: Frontend
sidebar_position: 5
---

Le frontend est une application **React 19** construite avec **Vite 8**, écrite en
TypeScript strict et découpée par écrans et composants. Elle consomme l'API
`/api/v1` via une couche de services validée par les schémas Zod partagés.

## Stack

| Rôle              | Outil                                          |
| ----------------- | ---------------------------------------------- |
| Rendu             | React 19, React DOM                            |
| Routage           | React Router 8 (`createBrowserRouter`)         |
| État serveur      | TanStack Query 5                               |
| Formulaires       | React Hook Form + résolveurs Zod               |
| Validation        | Zod (schémas de `@2stagram/shared`)            |
| Temps réel        | `socket.io-client`                             |
| Recadrage d'image | `react-easy-crop`                              |
| Styles            | CSS Modules et variables CSS de `src/styles/`  |
| Tests             | Vitest (environnement jsdom) + Testing Library |
| Build             | Vite (`npm run build`, sortie `frontend/dist`) |

## Structure

```text
frontend/src/
├── main.tsx              point d'entrée React
├── router.tsx            routes publiques et protégées
├── pages/                écrans de l'application
├── components/           composants réutilisables (dont components/ui/)
├── hooks/                requêtes TanStack Query et actions
├── services/             client API, services par domaine, Socket.IO
├── styles/               reset et variables de la charte graphique
└── assets/               ressources statiques
```

### Routes principales

| Chemin                                                                | Écran                                    | Accès             |
| --------------------------------------------------------------------- | ---------------------------------------- | ----------------- |
| `/connexion`, `/inscription`                                          | `LoginPage`, `RegisterPage`              | public            |
| `/mot-de-passe-oublie`, `/reinitialisation`                           | `PasswordRecovery`                       | public            |
| `/profil/:username`                                                   | profil public                            | public / connecté |
| `/`                                                                   | fil d'accueil (`HomePage`)               | session           |
| `/publier`, `/publications/:postId`, `/publications/:postId/modifier` | `PostEditorPage`, `PostPage`             | session           |
| `/tendances/:tag?`, `/recherche`, `/membres`                          | tendances, recherche, `MemberSearchPage` | session           |
| `/messages`, `/notifications`, `/amis`                                | messagerie, notifications, relations     | session           |
| `/moderation`                                                         | file de signalements (`ReportsPage`)     | session           |
| `/enregistrements`, `/mes-repartages`                                 | favoris privés et repartages             | session           |
| `/parametres`, `/parametres/profil`                                   | réglages, édition du profil              | session           |

Les routes protégées sont enveloppées par `RequireAuth` dans `router.tsx`. Une
page inconnue affiche `NotFoundPage`.

## Accès aux données

- **Services uniquement** : ESLint interdit `fetch`, `XMLHttpRequest` et
  `window.fetch` dans les composants et hooks ; les appels HTTP vivent dans
  `src/services/`.
- **Client commun** : `services/api-client.ts` expose `apiRequest`, qui ajoute le
  préfixe `/api/v1`, envoie le cookie de session (`credentials: 'same-origin'`),
  pose `X-CSRF-Protection: 1` sur les méthodes non sûres, valide la réponse avec le
  schéma Zod fourni et lève un `ApiError` (`status`, `code`, `details`,
  `retryAfterSeconds`). Les messages d'erreur affichés se basent sur le `code`,
  jamais sur le texte brut du serveur.
- **TanStack Query** : les hooks de `src/hooks/` portent les clés de requête
  (`['posts']`, `['notifications', viewer]`, `['private-messages', viewer]`,
  `['relations']`, `['profile']`, `['members']`, `['hashtags']`…) et les mutations
  associées. Une réponse `401` déclenche le retour à la connexion via
  `setUnauthorizedHandler`.
- **Temps réel** : `services/live-updates.ts` ouvre une connexion Socket.IO
  (`transports: ['websocket']`, `withCredentials`) dès qu'une session est
  authentifiée. Les événements `notification:created`, `conversation:changed` et
  `access:changed` invalident ou réinitialisent les requêtes concernées ; la
  reconnexion provoque une relecture complète. Les événements ne transportent
  aucune donnée métier fiable : seules les routes HTTP font foi.

## Écrans et composants notables

- **Fil et publications** : `FeedPage`, `PostCard`, `PostVotes`, `SavePost`,
  `ReshareButton`, `Comments`, `CommentForm`.
- **Éditeur de publication** : `PostEditorPage`, `MediaPicker`, `PhotoEditor`
  (rotation, recadrage, réglages, 6 filtres), `post-draft.ts` pour conserver un
  brouillon.
- **Profil et compte** : `ProfilePage`, `EditProfilePage`, `AccountSettings`,
  `ProfileElements`, `FriendActions`.
- **Relationnel et messagerie** : `FriendsPage`, `MemberSearchPage`,
  `NotificationsPage`, `MessagesPage`, `ConversationForms`, `MessageComposer`,
  `GroupControls`, `MessageAttachment`.
- **Modération** : `ReportsPage`, `ReportForm`, `Decisions`.
- **Interface commune** : `components/ui/Button.tsx`, `TextField.tsx`,
  `PageLayout.tsx`, `States.tsx` (chargement, erreur, vide).

## Conventions d'interface

Les règles détaillées figurent dans `frontend/AGENTS.md`. Les points contrôlés par
ESLint et la revue :

- Structure HTML sémantique en JSX, styles en **CSS Modules** ; l'attribut `style`
  en ligne est interdit, de même que `dangerouslySetInnerHTML`.
- Pas de `onClick` sur `div` ou `span` : utiliser un `button` ou un `a`.
- Exports nommés, composants et hooks en PascalCase, fichiers kebab-case hors
  composants/hooks.
- Accessibilité : navigation clavier, focus visible, libellés explicites, états de
  chargement/erreur/vide.
- Rendu vérifié aux largeurs **360, 768 et 1280 px** (`npm run test:smoke`), avec des
  contenus longs et les quatre états (nominal, chargement, vide, erreur).
- Aucune donnée utilisateur injectée comme HTML ; React échappe le texte par défaut.

## Tests frontend

Les tests sont colocalisés (`*.test.ts`, `*.test.tsx`) et exécutés par Vitest en
environnement `jsdom` avec Testing Library :

```sh
npm test -w @2stagram/frontend      # projet frontend uniquement
npm run test:coverage               # tous les projets avec couverture
npm run test:smoke                  # contrôle navigateur 360 / 768 / 1280 px
```

Les services HTTP sont simulés dans les tests unitaires ; les parcours complets
sont couverts par Playwright (`tests/e2e/`) sur une pile Compose réelle.
