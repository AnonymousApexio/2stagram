# 2stagram

**2stagram** est un réseau social complet développé en TypeScript dans le cadre de la
SAÉ 5.02. Autour d'un fil de publications photo et vidéo, il réunit les usages
essentiels d'un réseau social moderne : hashtags et tendances, retouche d'image,
relations d'amitié et blocages, commentaires et réactions, notifications, messagerie
privée temps réel (individuelle et en groupe) et modération des contenus.

L'application est pensée pour une **démonstration locale** avec des comptes fictifs
préremplis. Elle ne doit pas être exposée directement sur Internet.

> Version finale : **v1.3** (release GitHub
> [`v1.3`](https://github.com/AnonymousApexio/2stagram/releases/tag/v1.3)).

## Sommaire

- [Fonctionnalités](#fonctionnalités)
- [Aperçu technique](#aperçu-technique)
- [Structure du dépôt](#structure-du-dépôt)
- [Prérequis](#prérequis)
- [Démarrage rapide](#démarrage-rapide)
- [Comptes de démonstration](#comptes-de-démonstration)
- [Configuration](#configuration)
- [Scripts npm](#scripts-npm)
- [Tests, qualité et intégration continue](#tests-qualité-et-intégration-continue)
- [Docker](#docker)
- [Documentation](#documentation)
- [Contribution](#contribution)
- [Sécurité](#sécurité)
- [Licence](#licence)

## Fonctionnalités

- **Publications et médias** : photo (JPEG, PNG, WebP, GIF jusqu'à 300 images) ou
  vidéo MP4 jusqu'à 25 Mio, retouche photo (rotation, recadrage, réglages et
  6 filtres), favoris privés, repartages avec légende facultative, commentaires et
  réactions (votes) sur les publications et les commentaires.
- **Hashtags, recherche et tendances** : hashtags cliquables, tendances sur sept
  jours, barre de recherche unifiée (membres et `#hashtags`).
- **Profil et relations** : avatar, bio, modification des identifiants et du mot de
  passe, suppression/anonymisation du compte, visibilité des publications (public ou
  amis), demandes d'amitié, acceptation, refus, blocage bilatéral.
- **Notifications** : liste privée, compteur de non-lues et mise à jour en temps réel
  pour les demandes d'amitié, commentaires, réactions, messages et décisions de
  modération.
- **Messagerie temps réel** : conversations privées et groupes, pièces jointes
  protégées (images et MP4), badge global de messages non lus, marquage comme lu.
- **Mot de passe oublié** : lien à usage unique valable 10 minutes, révocation
  atomique des sessions ; en démonstration locale, le lien est récupérable via une
  boîte opérateur (`scripts/boite-demo.mjs`).
- **Signalements et modération** : signalement des publications, commentaires et
  profils, file de dossiers, avertissement, bannissement (avec coupure immédiate des
  sessions et connexions temps réel) et levée de sanction.

## Aperçu technique

| Domaine          | Technologies                                                                         |
| ---------------- | ------------------------------------------------------------------------------------ |
| Frontend         | React 19, Vite 8, React Router 8, TanStack Query, React Hook Form, Zod, CSS Modules  |
| Backend          | Node 24 (TypeScript natif), Express 5, Socket.IO, Pino, Helmet, Multer               |
| Base de données  | SQLite (`better-sqlite3`), Drizzle ORM, `drizzle-kit`                                |
| Médias           | `file-type`, `sharp`, ExifTool (MP4)                                                 |
| Authentification | Sessions serveur (`express-session` + store SQLite), `argon2id`, CSRF, rate limiting |
| Tests            | Vitest 5 (unitaires, intégration, couverture), Playwright (smoke et E2E)             |
| Qualité          | TypeScript strict, ESLint, Prettier, Husky, lint-staged, commitlint, SonarCloud      |
| CI/CD            | GitHub Actions (qualité, Docker, smoke navigateur, E2E, documentation)               |
| Documentation    | Docusaurus 3, TypeDoc, OpenAPI (généré depuis Zod)                                   |
| Conteneurisation | Docker multi-stage (`backend`, `frontend`, `demo`), Docker Compose, Nginx            |

```text
Navigateur ──► Frontend React/Vite ──► API HTTP /api/v1 (Express) ──► SQLite + médias
                     │                        │
                     └── Socket.IO ◄──────────┘ (invalidation temps réel)
```

En mode démonstration (`npm start`), un seul processus Node sert le frontend compilé,
l'API et Socket.IO sur le port `4173`. En mode Compose, Nginx sert le frontend et
relaie `/api/` et `/socket.io/` vers le conteneur backend.

## Structure du dépôt

```text
2stagram/
├── backend/              API Express, temps réel, accès aux données et médias
│   ├── drizzle/          migrations SQLite générées par drizzle-kit
│   ├── src/
│   │   ├── routes/       déclaration des routes /api/v1
│   │   ├── controllers/  adaptation HTTP des cas d'usage
│   │   ├── services/     logique métier (auth, publications, messages, modération…)
│   │   ├── repositories/ requêtes et persistance SQLite
│   │   ├── middlewares/  protection CSRF/origine, uploaded, rate limiting
│   │   ├── lib/          base de données, sessions, médias, OpenAPI
│   │   └── db/           seed de développement, sauvegardes, médias de démo
│   ├── tests/            tests d'intégration HTTP/BDD (supertest)
│   └── README.md         repères backend
├── frontend/             application React + Vite
│   ├── src/
│   │   ├── pages/        écrans (connexion, fil, profil, messages, modération…)
│   │   ├── components/   composants réutilisables (cartes, éditeur photo, formulaires…)
│   │   ├── hooks/        requêtes TanStack Query et actions
│   │   ├── services/     client API, validation Zod, Socket.IO
│   │   └── styles/       variables de la charte graphique
│   └── README.md         repères frontend
├── shared/               contrats et schéma partagés
│   └── src/
│       ├── schemas/      schémas Zod utilisés par le backend et le frontend
│       └── db/           schéma Drizzle (24 tables) et tests associés
├── scripts/              amorçage, lancement démo/dev, seed, sauvegardes, docs
├── infra/                configuration Nginx (reverse proxy)
├── tests/                smoke navigateur, parcours E2E Playwright, fixtures, tests Docker
├── docs/                 documentation publiée par Docusaurus
│   ├── developpeur/      guide du développeur (démarrage, architecture, tests…)
│   ├── api/              contrat HTTP/WebSocket et OpenAPI généré
│   ├── db/               schéma SQLite détaillé et décisions de conception
│   ├── adr/              décisions d'architecture (ADR)
│   └── outillage.md      CI, qualité et Docker
├── docs-site/            site Docusaurus (hors workspaces npm, lockfile dédié)
├── livrables/            documentation utilisateur et rapport de gestion (Word)
├── .github/              workflows GitHub Actions, Dependabot, gabarit de PR
├── Dockerfile            images multi-stage backend, frontend et démo
├── compose.yaml          pile de développement (backend + frontend Nginx)
├── vitest.config.ts      projets de tests et seuils de couverture
├── playwright.config.ts  parcours E2E (desktop + mobile)
├── package.json          workspaces npm et scripts racine
└── AGENTS.md             règles de contribution et repères de qualité
```

Les sources applicatives sont dans les trois workspaces npm `shared`, `backend` et
`frontend`. `shared` est le seul workspace compilé avec `tsc` ; le backend est exécuté
directement par Node 24 et le frontend est construit par Vite.

## Prérequis

- **Node.js** : version `24.15` ou plus récente de la branche 24, ou `26.x`
  (`>=24.15.0 <25 || >=26 <27`).
- **npm** : version `11` ou `12`.
- **ExifTool** : requis pour le traitement des vidéos MP4. Il est déjà inclus dans
  les images Docker ; en local, l'installer et le placer dans le `PATH`
  (`libimage-exiftool-perl` sous Debian/Ubuntu, `exiftool` via Homebrew ou Chocolatey).
- **Docker** (facultatif) : uniquement pour lancer l'image autonome ou la pile
  Compose.
- **Git** : pour les hooks Husky et la contribution.

## Démarrage rapide

### Option 1 - Démonstration locale avec `npm start` (recommandée)

Depuis la racine du dépôt :

```sh
npm install
npm start
```

Ouvrir ensuite **http://127.0.0.1:4173**.

`npm start` compile `shared` et le frontend, puis démarre un serveur unique. Au
premier lancement, la base SQLite et les médias sont créés dans `data/`, et les dix
comptes fictifs sont insérés si la base est vide. Les démarrages suivants
réutilisent ces données : `npm start` suffit. `Ctrl+C` arrête le serveur.

### Option 2 - Image Docker de la release v1.2

L'archive `04-2stagram-image-docker.tar.gz` est publiée dans les
[releases GitHub](https://github.com/AnonymousApexio/2stagram/releases/tag/v1.2)
(Linux x86-64, ExifTool inclus, ~122 Mo). Depuis le dossier contenant l'archive :

```sh
docker load -i 04-2stagram-image-docker.tar.gz
docker run -d --name deuxstagram -p 127.0.0.1:4173:4173 -v deuxstagram-data:/app/data 2stagram:1.2
```

Ouvrir **http://127.0.0.1:4173**. Arrêter avec `docker stop deuxstagram`, reprendre
avec `docker start deuxstagram` : la base reste dans le volume nommé
`deuxstagram-data`. Sans l'archive, l'image peut être reconstruite depuis les
sources avec `docker build --target demo -t 2stagram:1.2 .`.

### Option 3 - Développement en mode séparé

```sh
npm run setup     # crée .env avec un SESSION_SECRET aléatoire
npm run db:seed   # facultatif : insère les 10 comptes fictifs (base vide)
npm run dev       # backend sur :3000, frontend Vite sur :5173
```

Ouvrir **http://127.0.0.1:5173**. Les données de ce mode sont stockées dans
`db/2stagram.db` et `media/`, séparément de `data/` utilisé par `npm start`.

### Option 4 - Pile Docker Compose (développement)

```sh
npm run docker:up    # npm run setup puis docker compose up --build
npm run docker:down
```

L'application est servie sur **http://127.0.0.1:8080** (Nginx + backend), avec les
volumes `db`, `media` et `backups`. La pile tourne en `NODE_ENV=production` sur une
base vierge : créer un compte ou lancer les tests E2E.

## Comptes de démonstration

Le mot de passe commun de tous les comptes préremplis est
`motdepasse-dev-2stagram`. L'adresse e-mail suit toujours le schéma
`<pseudo>@example.com`.

| id  | Pseudo          | E-mail                      | Rôle           |
| --- | --------------- | --------------------------- | -------------- |
| 1   | `dash_1`        | `dash_1@example.com`        | administration |
| 2   | `scenario_2`    | `scenario_2@example.com`    | modération     |
| 3   | `freezing_3`    | `freezing_3@example.com`    | membre         |
| 4   | `instruction_4` | `instruction_4@example.com` | membre         |
| 5   | `icecream_5`    | `icecream_5@example.com`    | membre         |
| 6   | `abacus_6`      | `abacus_6@example.com`      | membre         |
| 7   | `nectarine_7`   | `nectarine_7@example.com`   | membre         |
| 8   | `fundraising_8` | `fundraising_8@example.com` | membre         |
| 9   | `stock_9`       | `stock_9@example.com`       | membre         |
| 10  | `provision_10`  | `provision_10@example.com`  | membre         |

Exemple : se connecter avec `instruction_4` / `motdepasse-dev-2stagram` (ou
`instruction_4@example.com`). Pour la récupération de mot de passe en démo locale,
récupérer le lien reçu par un compte avec :

```sh
node scripts/boite-demo.mjs instruction_4@example.com
```

(Avec l'image Docker : `docker exec deuxstagram node scripts/boite-demo.mjs <adresse>`.)

## Configuration

Copier `.env.example` vers `.env` (ou lancer `npm run setup`) et adapter les valeurs.
Le fichier `.env` n'est jamais versionné.

| Variable             | Valeur par défaut          | Rôle                                                                   |
| -------------------- | -------------------------- | ---------------------------------------------------------------------- |
| `NODE_ENV`           | `development`              | Mode d'exécution (`production` active les contrôles renforcés)         |
| `PORT`               | `3000`                     | Port du backend en mode séparé                                         |
| `HOST`               | `127.0.0.1`                | Interface d'écoute du backend                                          |
| `WEB_PORT`           | `8080`                     | Port HTTP exposé par Compose                                           |
| `TRUST_PROXY`        | -                          | Nombre de reverse-proxies de confiance (ex. `1` derrière Nginx)        |
| `SESSION_SECRET`     | généré par `npm run setup` | Secret de signature des sessions (24 caractères minimum en production) |
| `DATABASE_PATH`      | `./db/2stagram.db`         | Fichier SQLite (mode dev/Compose)                                      |
| `MEDIA_PATH`         | `./media`                  | Dossier de stockage des médias                                         |
| `BACKUP_DIR`         | `./backups`                | Dossier des sauvegardes SQLite                                         |
| `BACKUP_RETENTION`   | `7`                        | Nombre de sauvegardes conservées                                       |
| `MAX_UPLOAD_SIZE_MB` | `25`                       | Taille maximale d'un fichier envoyé (Mio)                              |
| `RESET_PUBLIC_URL`   | -                          | URL publique utilisée dans les liens de réinitialisation               |
| `RESET_FROM`         | -                          | Expéditeur des e-mails de récupération                                 |
| `RESEND_API_KEY`     | -                          | Clé d'API du service d'envoi d'e-mails                                 |

En mode démonstration, `DEMO_PORT` permet de changer le port `4173`,
`DEMO_DATA=0` désactive le seed automatique et `DEMO_MAIL=0` désactive la boîte
locale de récupération de mot de passe.

## Scripts npm

| Commande                                         | Description                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| `npm start`                                      | Construit le projet et lance la démo locale sur `http://127.0.0.1:4173`  |
| `npm run setup`                                  | Crée `.env` à partir de `.env.example` avec un secret aléatoire          |
| `npm run dev`                                    | Lance `shared` en watch, le backend (`:3000`) et Vite (`:5173`)          |
| `npm run dev:backend`                            | Lance uniquement le backend en watch                                     |
| `npm run dev:frontend`                           | Lance uniquement le frontend Vite                                        |
| `npm run build`                                  | Compile `shared` puis le frontend (`frontend/dist`)                      |
| `npm run build:shared`                           | Compile le workspace `shared`                                            |
| `npm run docker:up` / `down`                     | Démarre / arrête la pile Compose                                         |
| `npm run db:generate`                            | Génère une migration Drizzle (`-- --name <description>`)                 |
| `npm run db:seed`                                | Préremplit la base de développement avec les comptes et contenus fictifs |
| `npm run db:backup`                              | Crée une sauvegarde cohérente de la base SQLite                          |
| `npm run db:restore -- <fichier.db \| --latest>` | Restaure une sauvegarde gérée                                            |
| `npm run typecheck`                              | Vérifie les types TypeScript de tous les workspaces et des outils        |
| `npm run lint` / `lint:fix`                      | Analyse ESLint (zéro avertissement toléré) / correction automatique      |
| `npm run format` / `format:check`                | Formate avec Prettier / vérifie le formatage                             |
| `npm test`                                       | Lance les tests Vitest (backend, frontend, shared, outillage)            |
| `npm run test:watch`                             | Lance Vitest en mode watch                                               |
| `npm run test:coverage`                          | Lance les tests avec rapport et seuils de couverture                     |
| `npm run test:e2e`                               | Parcours E2E Playwright (nécessite une instance Compose sur `:8080`)     |
| `npm run test:smoke`                             | Contrôle de démarrage navigateur à 360, 768 et 1280 px                   |
| `npm run check`                                  | Enchaîne format, lint, types, tests avec couverture et build             |
| `npm run audit:dependencies`                     | Audit des dépendances applicatives                                       |
| `npm run sbom`                                   | Génère un SBOM CycloneDX des dépendances                                 |
| `npm run docs:api`                               | Génère la référence TypeScript TypeDoc dans `docs/api/generated`         |
| `npm run docs:publications`                      | Régénère le contrat OpenAPI depuis les schémas Zod                       |
| `npm run docs:site`                              | Génère TypeDoc, synchronise et construit le site Docusaurus              |
| `npm run docs:dev`                               | Démarre le site Docusaurus en local sur `http://localhost:3001`          |
| `npm run audit:docs`                             | Contrôle les dépendances du site documentaire                            |
| `npm run audit:docs:strict`                      | Même contrôle sans exception                                             |

## Tests, qualité et intégration continue

- **Tests unitaires et d'intégration (Vitest)** : colocalisés à côté du code testé
  (`*.test.ts` / `*.test.tsx`), plus `backend/tests/integration/` pour les tests
  HTTP/BDD réels. Quatre projets Vitest : `backend`, `frontend` (jsdom), `shared`
  et `tooling`. La couverture exige **70 % de lignes et de branches par fichier**.
- **Tests de bout en bout (Playwright)** : `npm run test:e2e` exécute les parcours
  inscription, amitié, messages privés et publication MP4 sur une instance Compose
  isolée (`http://localhost:8080`), en desktop Chrome et mobile Pixel 5. Le job
  GitHub est déclenché manuellement ou sur les PR portant le label `grand-ajout`.
- **Smoke navigateur** : `npm run test:smoke` vérifie le démarrage de l'interface
  aux largeurs 360, 768 et 1280 px (port `4183`, surchargeable via `SMOKE_PORT`).
  Installer Chromium au préalable : `npm exec --no -- playwright install chromium`.
- **Contrôle local complet** : `npm run check`, puis
  `npm run audit:dependencies`. Les rapports sont produits dans `coverage/` et
  `test-results/`.
- **Intégration continue (GitHub Actions)** :
  - `ci.yml` (push sur `main`, PR, manuel) : job `quality` (`npm ci`, `npm run check`,
    audit des dépendances, SBOM, commitlint sur les PR, SonarCloud si configuré),
    job `docker` (build Compose, test MP4 conteneurisé, démarrage et contrôle HTTP)
    et job `browser-smoke`.
  - `e2e.yml` : parcours Playwright sur la pile Compose (PR `grand-ajout` ou manuel).
  - `docs.yml` : audit documentaire (PR, planifié, `main`), build TypeDoc + Docusaurus
    sur déclenchement manuel.
  - Actions épinglées par SHA, Dependabot, hooks Husky (`lint-staged` puis
    `commitlint`) installés par `npm ci` dans un dépôt Git.

Le détail du pipeline et des réglages externes est décrit dans
[`docs/outillage.md`](docs/outillage.md).

## Docker

Le `Dockerfile` multi-stage définit trois cibles :

- **`backend`** : Node 24 Debian slim non-root, ExifTool inclus, modules natifs
  (`argon2`, `better-sqlite3`, `sharp`), écoute sur `3000`.
- **`frontend`** : Nginx Alpine non-root qui sert le bundle statique et relaie
  `/api/` et `/socket.io/` vers le backend (limite d'upload 26 Mio).
- **`demo`** : image autonome `2stagram:1.2` (frontend + backend + ExifTool + comptes
  préremplis) sur le port `4173`, données persistées dans `/app/data`, avec
  `HEALTHCHECK`.

La pile `compose.yaml` exécute les conteneurs en lecture seule (`read_only`,
`cap_drop: ALL`, `no-new-privileges`) avec des volumes `db`, `media` et `backups`
séparés. Sauvegarde et restauration :

```sh
npm run db:backup
npm run db:restore -- --latest
# dans Compose :
docker compose exec backend node scripts/db-backup.ts
docker compose run --rm --no-deps backend node scripts/db-restore.ts --latest
```

## Documentation

- **Documentation utilisateur (Word)** :
  [`livrables/Documentation_Utilisateur_2stagram.docx`](livrables/Documentation_Utilisateur_2stagram.docx)
  - installation pas-à-pas et prise en main de l'application.
- **Rapport de gestion de projet (Word)** :
  [`livrables/Rapport_Gestion_Projet_2stagram.docx`](livrables/Rapport_Gestion_Projet_2stagram.docx).
- **Documentation technique (Docusaurus)** : guide du développeur dans
  [`docs/developpeur/`](docs/developpeur/index.md), publié avec le site Docusaurus
  (`npm run docs:site`, sortie HTML dans `docs-site/build/`).
- **Références** :
  - [Installation et parcours de démonstration](docs/utilisation.md)
  - [Contrat HTTP et WebSocket](docs/api/README.md)
  - [Schéma SQLite et décisions](docs/db/Readme.md)
  - [Outillage, CI et Docker](docs/outillage.md)
  - [Suivi des dépendances](docs/dependances.md)
  - [Décisions d&#39;architecture (ADR)](docs/adr/0001-typescript.md)
  - [Journal des changements](CHANGELOG.md)

Pour construire le site documentaire :

```sh
npm ci --prefix docs-site
npm run docs:site     # génère docs-site/build/
npm run docs:dev      # http://localhost:3001
```

Docusaurus possède son propre `package-lock.json`, hors workspaces. TypeDoc génère la
référence TypeScript dans `docs/api/generated`, copiée dans le site sous
`/reference/`. Le contrat OpenAPI est régénéré avec `npm run docs:publications`.

## Contribution

- Lire [`AGENTS.md`](AGENTS.md) (règles racine) et les `AGENTS.md` de chaque
  périmètre (`backend/`, `frontend/`, `shared/`).
- La convention de programmation de l'équipe sert de référentiel commun pour le
  nommage, les tests, la revue de code et la sécurité.
- Travailler sur une branche `type/sujet-en-kebab-case` (`feat/`, `fix/`, `docs/`,
  `chore/`, `test/`, `refactor/`, `security/`…), jamais directement sur `main`.
- Commits en **Conventional Commits** (`feat(scope): …`), vérifiés par commitlint.
- Toute modification passe par une **Pull Request** décrivant le contexte, les cas
  limites, les vérifications, l'impact sécurité et la documentation mise à jour
  (gabarit dans `.github/pull_request_template.md`). Taille visée : 400 lignes de
  code hors généré/lockfiles.
- Avant de demander une revue : `npm run check` et `npm run audit:dependencies`.
  Couverture du code modifié ≥ 70 % lignes/branches et pas de baisse de la
  couverture globale.
- Ne pas ajouter de dépendance, modifier le schéma ou désactiver un test sans accord
  explicite des responsables concernés (Tech Lead, Admin BDD, DevOps…).

## Sécurité

- Mots de passe hachés avec **argon2id** ; sessions serveur stockées en SQLite,
  cookie `httpOnly`/`sameSite=lax`, révocation possible (modération, changement de
  mot de passe, réinitialisation).
- Protection CSRF par en-tête et vérification d'origine, Helmet et en-têtes de
  sécurité (CSP, `X-Frame-Options: DENY`…), limitation de débit sur les routes
  sensibles, validation systématique des entrées avec Zod.
- Uploads contrôlés : taille limitée, type vérifié par magic bytes, ré-encodage des
  images avec `sharp`, nettoyage des métadonnées MP4 par ExifTool, noms aléatoires et
  stockage hors code.
- Conteneurs non-root, en lecture seule, sans capacités Linux ; l'application n'est
  exposée que sur l'interface locale. Les secrets ne sont jamais versionnés.
- Les dépendances et le site documentaire font l'objet d'audits réguliers
  (`npm run audit:dependencies`, `npm run audit:docs`) ; voir
  [`docs/dependances.md`](docs/dependances.md)

## Licence

Projet réalisé dans un cadre pédagogique (SAÉ 5.02). Aucune licence open source n'est
déclarée dans ce dépôt.
