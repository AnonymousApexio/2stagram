---
title: Démarrage et modes d'exécution
sidebar_label: Démarrage
sidebar_position: 2
---

Le projet propose quatre façons de lancer l'application. Elles ne partagent pas
les mêmes données : la démonstration stocke dans `data/`, le développement séparé
dans `db/` et `media/`, et Compose dans ses volumes Docker.

## Prérequis

- **Node.js** `24.15` ou plus récent de la branche 24, ou Node `26`
  (`>=24.15.0 <25 || >=26 <27`). Le fichier `.nvmrc` indique la version attendue.
- **npm** 11 ou 12.
- **ExifTool** dans le `PATH` pour le traitement des vidéos MP4. Il est fourni par
  les images Docker.
- **Git** pour les hooks Husky.
- **Docker** uniquement pour les modes conteneurisés (image `demo` et Compose).

## Installation des dépendances

Depuis la racine du dépôt :

```sh
npm ci
```

`npm ci` reproduit exactement `package-lock.json` et installe les trois
workspaces (`shared`, `backend`, `frontend`). Dans un dépôt Git, il installe aussi
les hooks Husky (`lint-staged` puis `commitlint`). `npm install` reste possible
pour une première installation sans lockfile.

Le site documentaire est un projet séparé, hors workspaces, avec son propre
verrou :

```sh
npm ci --prefix docs-site
```

## Mode 1 — Démonstration locale (`npm start`)

```sh
npm start
```

Cette commande :

1. compile `shared` (`npm run build:shared`) puis le frontend avec Vite
   (`frontend/dist`) ;
2. exécute `scripts/start.ts`, serveur Express unique qui sert le frontend
   statique, l'API `/api/v1` et Socket.IO sur `http://127.0.0.1:4173` ;
3. crée `data/2stagram.sqlite` et `data/media/` si nécessaire ;
4. insère les dix comptes fictifs et les contenus de démonstration si la base
   est vide (en mode développement).

Le serveur vérifie l'en-tête `Host` (seuls `127.0.0.1:4173` et
`localhost:4173` sont acceptés), applique une CSP stricte et ouvre une boîte aux
lettres locale pour les liens de réinitialisation de mot de passe. Cette boîte
n'expose qu'un canal local protégé par un secret stocké dans `data/.mailbox` ;
l'outil `scripts/boite-demo.mjs` permet de lire le dernier lien d'un compte :

```sh
node scripts/boite-demo.mjs instruction_4@example.com
```

Variables utiles : `DEMO_PORT` (port, `4173` par défaut), `DEMO_DATA=0` (désactive
le seed automatique), `DEMO_MAIL=0` (désactive la boîte locale), `DEMO_CONTAINER=1`
(écoute sur `0.0.0.0`, utilisé par l'image Docker).

Pour repartir d'une base vierge, arrêter le serveur puis supprimer le dossier
`data/`.

## Mode 2 — Développement séparé (`npm run dev`)

```sh
npm run setup     # crée .env à partir de .env.example avec un SESSION_SECRET aléatoire
npm run db:seed   # facultatif : préremplit la base de développement
npm run dev
```

`npm run dev` lance en parallèle trois processus surveillés :

| Processus | Commande réelle                             | Port / rôle                                  |
| --------- | ------------------------------------------- | -------------------------------------------- |
| shared    | `tsc -p shared/tsconfig.build.json --watch` | recompile `shared/dist` à chaque changement  |
| backend   | `node --watch backend/src/server.ts`        | API et Socket.IO sur `http://127.0.0.1:3000` |
| frontend  | Vite (`frontend/vite.config.ts`)            | interface sur `http://127.0.0.1:5173`        |

Vite relaie `/api` et `/socket.io` (WebSocket compris) vers le backend défini par
`PORT` dans `.env` (3000 par défaut). Les données sont dans `db/2stagram.db`
(`DATABASE_PATH`) et `media/` (`MEDIA_PATH`).

Les commandes `npm run dev:backend` et `npm run dev:frontend` lancent seulement un
des deux côtés ; `npm run build:shared` est alors exécuté au préalable.

## Mode 3 — Pile Docker Compose

```sh
npm run docker:up     # npm run setup puis docker compose up --build
npm run docker:down   # arrêt et suppression des conteneurs
```

- Le frontend Nginx est exposé sur `http://127.0.0.1:${WEB_PORT:-8080}` et relaie
  `/api/` et `/socket.io/` vers le conteneur `backend:3000`.
- Le backend tourne en `NODE_ENV=production`, avec `SESSION_SECRET` obligatoire
  (fourni par `.env` créé via `npm run setup`).
- La base démarre vierge : créer un compte ou lancer les parcours E2E. Les données
  persistent dans les volumes `db`, `media` et `backups`.
- Les deux conteneurs sont en lecture seule, sans capacités Linux
  (`read_only`, `cap_drop: ALL`, `no-new-privileges`).

Sauvegarde et restauration :

```sh
docker compose exec backend node scripts/db-backup.ts
docker compose run --rm --no-deps backend node scripts/db-restore.ts --latest
```

## Mode 4 — Image autonome `demo`

L'image publiée dans la release GitHub v1.2 s'exécute avec `docker load` puis
`docker run` (voir le [README du dépôt](https://github.com/AnonymousApexio/2stagram#démarrage-rapide)).
Pour la reconstruire depuis les sources :

```sh
docker build --target demo -t 2stagram:1.2 .
docker run -d --name deuxstagram -p 127.0.0.1:4173:4173 -v deuxstagram-data:/app/data 2stagram:1.2
```

La cible `demo` regroupe le frontend compilé, le backend, ExifTool, les scripts de
démonstration et le seed ; elle expose le port `4173` et persiste ses données dans
le volume `/app/data`.

## Vérifier l'installation

```sh
npm run check               # format, lint, types, tests avec couverture, build
npm run audit:dependencies
npm run docs:site           # nécessite npm ci --prefix docs-site au préalable
npm run audit:docs
```

Pour les tests navigateur, installer d'abord Chromium :

```sh
npm exec --no -- playwright install chromium
npm run test:smoke
```

## Dépannage

| Symptôme                                  | Piste                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------ |
| `Port 4173 is already in use`             | Arrêter l'autre instance ou lancer `DEMO_PORT=4174 npm start`                              |
| `Démarrage impossible. Vérifiez le port`  | Même cause : libérer le port ou choisir `DEMO_PORT`                                        |
| `SESSION_SECRET is required`              | Lancer `npm run setup` ou définir un secret d'au moins 24 caractères                       |
| Les vidéos MP4 échouent                   | Installer ExifTool et vérifier qu'il est dans le `PATH`                                    |
| Données de démo incohérentes après essais | Arrêter le serveur puis supprimer `data/` pour repartir d'une base vierge                  |
| Hooks Husky absents                       | Le dossier doit contenir `.git` ; sinon `git init -b main` puis `npm run prepare`          |
| Le site Docusaurus ne se construit pas    | Vérifier `npm ci --prefix docs-site`, puis `npm run docs:site`                             |
| Erreur de génération TypeDoc              | `npm run build:shared` doit avoir réussi ; `npm run docs:site` s'en charge automatiquement |
