---
title: Outillage, CI et Docker
sidebar_position: 6
---

# Outillage, CI et Docker

## Contrôles locaux

`npm ci` reproduit le lockfile exact. `npm run check` exécute dans l'ordre :
Prettier (`--check`), ESLint (`--max-warnings=0`), le typage TypeScript, les
tests avec couverture et le build (`shared` puis `frontend`). Ne pas utiliser
`npm audit fix --force` ni remplacer les outils sans validation.

ESLint vérifie notamment les exports nommés, TypeScript strict, les promesses,
les hooks React, les motifs de sécurité et les garde-fous JSX/HTTP. Prettier
formate sur 80 colonnes.

Vitest couvre `backend`, `frontend` (jsdom), `shared` et les scripts d'outillage
avec un seuil de 70 % sur les lignes et branches par fichier inclus. Les tests
unitaires sont colocalisés (`*.test.ts(x)`) et les tests d'intégration HTTP/BDD
sont dans `backend/tests/integration/`. Playwright couvre le smoke navigateur
(`npm run test:smoke`, 360/768/1280 px) et les parcours E2E (`npm run test:e2e`,
sur l'instance Compose au port 8080).

## Intégration continue (GitHub Actions)

- **CI (`ci.yml`)** : sur chaque PR et push sur `main`. Le job `quality` lance
  `npm ci`, `npm run check`, `npm run audit:dependencies`, la génération du
  SBOM (`sbom.json`), la vérification Conventional Commits et, s'il est
  configuré (`SONAR_PROJECT_KEY`, `SONAR_ORGANIZATION`, `SONAR_TOKEN`), le scan
  SonarCloud. Le job `docker` (après `quality`) construit et démarre la pile
  Compose. `browser-smoke` vérifie le rendu à 360, 768 et 1280 px en parallèle.
- **Parcours E2E (`e2e.yml`)** : déclenché manuellement ou sur les PR portant le
  label `grand-ajout` (changement de schéma, contrat, flux critique ou refonte
  transverse ; l'ajout isolé d'une route ne suffit pas à lui seul).
- **Documentation (`docs.yml`)** : `audit` tourne sur toutes les PR, chaque jour
  et sur `main` quand les fichiers de documentation ou d'audit changent. Le job
  `build` (TypeDoc + Docusaurus) se lance manuellement après réussite d'`audit`.

Toutes les actions GitHub sont épinglées à des SHA complets et suivies par
Dependabot (`.github/dependabot.yml`). Les hooks Husky (`lint-staged` puis
`commitlint`) sont installés par `npm ci` dans un dépôt Git ; ils complètent
les contrôles CI sans remplacer les protections de branche GitHub.

## Docker et modules natifs

Le `Dockerfile` multi-stage produit trois cibles :

- **`backend`** : Node 24 Debian slim non-root (`node`), avec
  `libimage-exiftool-perl` pour nettoyer les métadonnées MP4 et les modules
  natifs (`argon2`, `better-sqlite3`, `sharp`).
- **`frontend`** : Nginx Alpine non-root (`nginx`) servant le bundle statique et
  transmettant `/api/` et `/socket.io/` au backend sans réécriture (Upgrade /
  Connection activés, limite d'upload 25 Mio par fichier / 26 Mio par requête,
  JSON limité à 100 Kio).
- **`demo`** : image autonome (`2stagram:1.2`) regroupant frontend, backend,
  ExifTool et données préremplies sur le port `4173` avec persistance sur
  `/app/data`.

Dans `compose.yaml`, les deux conteneurs tournent en lecture seule (`read_only`,
`cap_drop: ALL`, `no-new-privileges:true`) avec volumes `db`, `media` et
`backups` séparés. Les sauvegardes SQLite suivent `docs/db/tables-et-contraintes.md`
(§6.4, `db.backup()` avec contrôle d'intégrité et rotation à 7 copies par défaut) :
`npm run db:backup` / `npm run db:restore -- <fichier.db | --latest>` en local, ou
`docker compose exec backend node scripts/db-backup.ts` (à planifier quotidiennement
côté hôte, ex. cron) et `docker compose run --rm --no-deps backend node scripts/db-restore.ts --latest`
après arrêt du service `backend`.
En local, `npm run setup` génère un `.env` avec un `SESSION_SECRET` aléatoire.
Pour le suivi de sécurité des dépendances, voir
[dependances.md](./dependances.md).
