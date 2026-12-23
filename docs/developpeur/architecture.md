---
title: Architecture
sidebar_label: Architecture
sidebar_position: 3
---

2stagram est une application **monolithe modulaire** : un backend Express unique et
un frontend React unique, reliés par des contrats Zod partagés et une base SQLite.
Le temps réel repose sur Socket.IO, utilisé uniquement comme signal d'invalidation.

## Vue d'ensemble

![Architecture](image/architecture.png)

Les trois workspaces npm sont `shared`, `backend` et `frontend`. `shared` est
compilé en JavaScript/déclarations via `tsc` et importé sous le nom
`@2stagram/shared`. Le backend est exécuté directement par Node 24 grâce à
l'effacement des types (`erasableSyntaxOnly`) : ses imports relatifs portent
l'extension `.ts`, sans `tsx` ni compilation préalable. Le frontend est compilé par
Vite.

## Flux d'une requête

1. Un écran React appelle un service de `frontend/src/services/`. Les composants
   et hooks n'appellent jamais `fetch` directement (règle ESLint).
2. `apiRequest` (`services/api-client.ts`) préfixe le chemin par `/api/v1`, envoie
   le cookie de session, ajoute `X-CSRF-Protection: 1` sur les mutations, valide la
   réponse avec le schéma Zod partagé et transforme toute erreur en `ApiError`
   portant un `code` stable.
3. Côté backend, la requête traverse les middlewares globaux (Helmet, CORS,
   session SQLite, journalisation Pino), puis les protections de mutation
   (origine autorisée, en-tête CSRF, limitation de débit).
4. Le routeur du domaine appelle un **controller** qui adapte la requête HTTP, puis
   un **service** qui porte les règles métier (droits, visibilité, idempotence,
   transactions) et un **repository** qui exécute les requêtes Drizzle.
5. Pour les mutations concernées, le middleware `observe` émet un événement
   Socket.IO vide (`conversation:changed`, `notification:created`,
   `access:changed`). Le client invalide alors les requêtes TanStack Query
   concernées et relit les données par HTTP.

## Répartition des responsabilités

| Workspace  | Rôle principal                                                                                 | Ne contient pas                                  |
| ---------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `shared`   | Schémas Zod (entrées/sorties), types dérivés, schéma Drizzle des 24 tables                     | Accès réseau, Express, DOM                       |
| `backend`  | Routes, contrôleurs HTTP, services métier, repositories, médias, sessions, temps réel, OpenAPI | JSX, état client                                 |
| `frontend` | Pages, composants, hooks TanStack Query, services HTTP, client Socket.IO, styles CSS Modules   | Accès direct à SQLite, règles métier de sécurité |

### Backend (`backend/src/`)

- `app.ts` : composition de l'application (`createApp`) — middlewares, sessions,
  temps réel, montage des routeurs `/api/v1`.
- `server.ts` : point d'entrée du mode séparé et de Compose (écoute le port `3000`).
- `routes/` : déclaration des routes et branchement des protections par domaine.
- `controllers/` : adaptation HTTP (authentification, publications, réactions,
  réglages de publication, pièces jointes, réinitialisation).
- `services/` : règles métier (authentification, publications, commentaires,
  hashtags, amis, profil, compte, notifications, messages privés, signalements,
  réinitialisation de mot de passe, sauvegarde). `publication-runtime.ts` assemble
  les dépendances du domaine publications.
- `repositories/` : requêtes SQLite et transactions (un fichier par sous-domaine).
- `lib/` : base de données et migrations, sessions, traitement des médias
  (`sharp`, `publication-mp4.ts`, `photo-edits.ts`), erreurs, garde-fous, OpenAPI.
- `middlewares/` : protection des mutations, limitation de débit, upload, garde-fous
  médias.
- `db/` : seed de développement et sauvegardes.

### Frontend (`frontend/src/`)

- `router.tsx` : routes publiques (`/connexion`, `/inscription`,
  `/mot-de-passe-oublie`, `/reinitialisation`) et routes protégées par
  `RequireAuth`.
- `pages/` : un écran par fichier (fil, publication, profil, amis, messages,
  notifications, modération, paramètres…).
- `components/` : composants réutilisables (cartes de publication, commentaires,
  éditeur photo, formulaires de conversation, composants d'interface `ui/`).
- `hooks/` : accès aux données via TanStack Query et actions (réactions, amis,
  messages, profil, notifications).
- `services/` : client API, services par domaine et `live-updates.ts` pour
  Socket.IO.
- `styles/` : réinitialisation et variables de la charte graphique.

### Shared (`shared/src/`)

- `src/index.ts` : point d'entrée public, réexporte les schémas et types.
- `src/schemas/` : contrats Zod par domaine (auth, profil, publications,
  commentaires, hashtags, amis, notifications, messages privés, signalements,
  pièces jointes…). Ces schémas restent utilisables dans le navigateur : aucune
  dépendance Node, Express ou Drizzle.
- `src/db/schema.ts` : schéma Drizzle complet (24 tables, contraintes et index),
  exporté aussi via le sous-chemin `@2stagram/shared/db`.

## Décisions structurantes

Les choix techniques sont consignés dans les
[ADR](../adr/0001-typescript.md) :

| ADR  | Sujet                                                       |
| ---- | ----------------------------------------------------------- |
| 0001 | TypeScript strict pour tout le projet, Node 24 natif, Vite  |
| 0002 | Installation reproductible, versions épinglées et lockfiles |
| 0003 | Express 5.2.1 comme couche HTTP unique                      |
| 0004 | Sessions serveur (`express-session` + store SQLite)         |
| 0005 | SQLite, `better-sqlite3`, Drizzle ORM et `drizzle-kit`      |
| 0006 | Chaîne d'upload : `multer`, `file-type`, `sharp`, ExifTool  |

La base de données est décrite en détail dans le
[schéma SQLite](../db/Readme.md) (24 tables, 10 domaines, 65 décisions).
