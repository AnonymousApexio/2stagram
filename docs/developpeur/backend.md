---
title: Backend
sidebar_label: Backend
sidebar_position: 4
---

Le backend est une API Express 5 exécutée directement par Node 24 en TypeScript.
Il regroupe l'authentification, les publications et médias, les relations, la
messagerie, les notifications, la modération et le temps réel.

## Point d'entrée et composition

- `backend/src/server.ts` : crée l'application avec `createApp`, l'écoute sur
  `HOST`/`PORT` (par défaut `127.0.0.1:3000`) et branche les arrêts propres
  (`SIGINT`, `SIGTERM`).
- `backend/src/app.ts` : `createApp(options)` assemble Helmet, CORS, JSON limité à
  100 Kio, sessions SQLite, le middleware temps réel, la journalisation des
  mutations, puis monte les routeurs sous `/api/v1` et le gestionnaire d'erreurs.
- `scripts/start.ts` : variante « démo » utilisée par `npm start` et l'image
  `demo`. Elle crée `data/`, migre la base, applique le seed si la base est vide,
  sert `frontend/dist`, ajoute une CSP stricte et une vérification d'hôte, puis
  monte la même application API avec une origine autorisée `http://127.0.0.1:4173`.
- `backend/src/realtime.ts` : création du serveur Socket.IO, authentification par
  session, envoi des événements d'invalidation.

Les options de `createApp` permettent aux tests d'injecter une base en mémoire,
un répertoire de médias temporaire, une origine autorisée ou des limites de débit
réduites.

## Organisation des couches

| Couche         | Dossier                | Responsabilité                                                               |
| -------------- | ---------------------- | ---------------------------------------------------------------------------- |
| HTTP           | `routes/`              | Déclarer les chemins, méthodes et protections, puis déléguer aux controllers |
| Adaptation     | `controllers/`         | Lire la requête, appeler le service, formater la réponse HTTP                |
| Métier         | `services/`            | Droits, visibilité, idempotence, transactions, règles de modération          |
| Persistance    | `repositories/`        | Requêtes Drizzle, jointures, écritures transactionnelles                     |
| Infrastructure | `lib/`, `middlewares/` | Base SQLite, sessions, médias, erreurs, CSRF/origine, rate limiting, OpenAPI |

Les services ne connaissent pas `Request`/`Response` : ils reçoivent des
identifiants et des données validées par Zod. Les repositories ne décident pas
des droits. Les schémas d'entrée/sortie viennent de `@2stagram/shared`.

### Domaines et routeurs

| Domaine                         | Routeur(s)                                                                                                   | Préfixe                                             |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Authentification et sessions    | `auth-routes.ts`, `controllers/auth-controller.ts`                                                           | `/api/v1/auth`                                      |
| Profil et compte                | `profile.ts`, `account.ts`                                                                                   | `/api/v1` (`/profile/me`, `/users/…`, `/profile/…`) |
| Publications, médias, réactions | `publications.ts`, `publication-settings.ts`, `controllers/publications.ts`, `controllers/post-reactions.ts` | `/api/v1/posts`, `/api/v1/users/me/…`               |
| Commentaires                    | `comments.ts`                                                                                                | `/api/v1/posts/:postId/comments`                    |
| Hashtags et recherche           | `publications.ts` (mode `hashtags`)                                                                          | `/api/v1/hashtags`                                  |
| Relations et blocages           | `friends.ts`                                                                                                 | `/api/v1` (`/friends`, `/blocks`)                   |
| Notifications                   | `notifications.ts`                                                                                           | `/api/v1/notifications`                             |
| Messagerie privée               | `private-messages.ts`                                                                                        | `/api/v1/conversations`                             |
| Signalements et modération      | `reports.ts`                                                                                                 | `/api/v1/reports`, `/api/v1/moderation`             |

Le contrat détaillé (méthodes, corps, réponses, erreurs, idempotence) est dans
[le contrat HTTP et WebSocket](../api/README.md). Le contrat OpenAPI est régénéré
depuis les schémas Zod par `npm run docs:publications`.

## Conventions de code

- TypeScript strict : pas de `any`, de `@ts-ignore`/`@ts-nocheck`, ni d'assertion
  masquant une erreur.
- Imports relatifs avec extension `.ts` ; imports du partagé via `@2stagram/shared`
  (jamais ses sources internes). `shared` doit être compilé avant ses consommateurs
  (`npm run build:shared`).
- `erasableSyntaxOnly` : pas d'`enum`, de `namespace`, ni de propriétés de
  constructeur.
- Exports nommés uniquement, identifiants anglais, booléens `is`/`has`/`can`,
  unités explicites (`timeoutMs`), collections au pluriel.
- Repères de revue : environ 50 lignes par fonction, 3 niveaux d'imbrication,
  4 paramètres, 400 lignes par fichier ; justifier tout dépassement.
- TSDoc sur les fonctions, composants et hooks exportés : comportement, paramètres,
  retour, erreurs réellement possibles.
- `no-console` interdit dans les sources : la journalisation passe par Pino
  (`pino-http` pour les requêtes, logger dédié pour les publications).

## Gestion des erreurs

Les erreurs métier sont des `PublicationError` (statut HTTP, code stable, message,
détails) ou des `ZodError`. Le gestionnaire global (`handleError`) les convertit
dans le format unique de l'API :

```json
{ "code": "VALIDATION_ERROR", "message": "…", "details": null }
```

Les autres cas connus sont normalisés : JSON invalide (`400 INVALID_JSON`), corps
trop volumineux (`413 BODY_TOO_LARGE`), type de contenu non pris en charge
(`415 UNSUPPORTED_MEDIA_TYPE`), validation (`400 VALIDATION_ERROR`), route inconnue
(`404 NOT_FOUND`). En cas d'erreur inattendue, le code est `INTERNAL_ERROR` avec un
statut `500` et aucun détail interne n'est exposé. Les tests et le frontend
s'appuient sur `code`, jamais sur le texte du `message`.

## Requêtes et mutations

- **Protection des mutations** (`middlewares/request-protection.ts` et
  `lib/publication-guards.ts`) : l'en-tête `Origin` doit correspondre à une origine
  autorisée et `X-CSRF-Protection: 1` doit être présent ; le corps doit être
  `application/json` ou `multipart/form-data`, sinon `415`.
- **Sessions** (`lib/session-store.ts`) : cookie `2stagram.sid` (`httpOnly`,
  `sameSite=lax`, `secure` en production hors HTTP local), durée 7 jours glissants,
  stockage SQLite. Le hachage des mots de passe utilise **argon2id**
  (`mémoire 19456 Kio`, `timeCost 2`, `parallelism 1`).
- **Limitation de débit** : `express-rate-limit` sur la connexion (6 tentatives /
  10 min), l'inscription (3 / 10 min), la récupération de mot de passe (3 puis 6 /
  10 min) et des limiteurs par utilisateur sur les mutations sensibles
  (`middlewares/mutation-rate-limit.ts`). Les réponses `429` portent
  `Retry-After`, exposé par `ApiError.retryAfterSeconds`.
- **Idempotence** : certaines créations (publications, commentaires, repartages,
  messages) exigent une clé `Idempotency-Key` et réservent la clé en base pour
  éviter les doublons en cas de double soumission ou de rejeu.
- **Pagination** : les listes utilisent un curseur (`nextCursor`) à retransmettre
  dans `cursor`, avec les mêmes filtres et le même compte.
- **Médias** : `multer` borne la taille (25 Mio par défaut), `file-type` vérifie les
  magic bytes, `sharp` ré-encode les images (rotation, recadrage, filtres, suppression
  des métadonnées), ExifTool nettoie les MP4. Les fichiers sont stockés hors du code
  sous un nom aléatoire dans `MEDIA_PATH`, puis servis par des routes protégées.

## Temps réel

`createApp(...).attachLiveUpdates(server)` attache Socket.IO au serveur HTTP. Le
serveur reprend la session HTTP, vérifie l'origine de la poignée de main,
limite à 10 connexions simultanées par utilisateur et n'émet que des événements
sans contenu privé. Voir [API et temps réel](./api-temps-reel.md) pour la liste des
événements.

## Ajouter ou modifier une fonctionnalité

Le workflow backend est décrit dans `backend/AGENTS.md` et s'applique à toute
modification de comportement métier :

1. **Proposition** : lister routes (méthode, chemin, droits, entrées/sorties,
   existante ou à approuver) et tests prévus nommés `should_X_when_Y` (cas nominal,
   limites, droits sur la ressource, rejeu, entrée hostile, échec à mi-parcours).
2. **Arrêt et validation** explicite de cette liste.
3. **Tests rouges** : écrire les tests approuvés, les lancer et constater l'échec
   réel dû au comportement manquant.
4. **Implémentation** minimale pour passer au vert, sans assouplir une assertion.
5. **Vérification** : suites concernées puis `npm run check`.

Toute nouvelle route ou tout changement de contrat met à jour les schémas
`shared/`, la documentation API/BDD, les tests d'intégration et, si nécessaire,
une migration Drizzle validée par le responsable BDD.
