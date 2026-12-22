# Backend

Express 5 exécuté en TypeScript natif sous Node 24 (`--experimental-strip-types`),
avec persistance SQLite (`better-sqlite3` + Drizzle ORM), temps réel Socket.IO
et assainissement média (`sharp` + `exiftool`).
Lire `AGENTS.md` (racine et `backend/AGENTS.md`) avant toute modification.

Depuis la racine : `npm ci`, `npm run setup`, puis `npm run dev:backend`.
`npm run build:shared` précède le démarrage automatiquement.
Tests : `npm test -w @2stagram/backend` ; typage : `npm run typecheck`.

## Organisation

- `src/routes/` et `src/controllers/` : routes `/api/v1` (authentification,
  profils, publications, commentaires, hashtags, relations, notifications,
  messagerie privée, signalements et modération).
- `src/services/` et `src/repositories/` : logique métier, stockage média et
  requêtes SQLite.
- `src/middlewares/` et `src/lib/` : protection CSRF/origine, limitation de
  débit, gestion des sessions SQLite, génération OpenAPI et traitement média.
- `tests/integration/` : tests HTTP/BDD réels (unitaires colocalisés dans `src/`).

## Base de données

- Schéma : `shared/src/db/schema.ts` (documenté dans `docs/db/`).
- Connexion : `src/lib/database.ts`, toujours ouverte par `openDatabase()` pour
  appliquer les pragmas (WAL, clés étrangères, `busy_timeout`).
- Migrations : générées dans `drizzle/` par
  `npm run db:generate -- --name <description>`. Toute migration qui crée ou
  reconstruit `sessions` doit préserver `idx_sessions_user_id` (voir `schema.ts`).
- Seed de développement : `npm run db:seed` sur une base vide (`NODE_ENV=development`
  dans `.env`). Écrit les médias WebP dans `MEDIA_PATH` (`media` par défaut) avant
  la base ; les fichiers identiques sont réutilisés, un conflit arrête le seed sans
  écrasement.
- Sauvegardes (§6.4) : `npm run db:backup` et `npm run db:restore -- <fichier.db | --latest>`
  via `src/db/backup.ts` (`db.backup()`, contrôle d'intégrité et rotation).
