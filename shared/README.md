# Contrat partagé

Contrats Zod et types TypeScript partagés entre le backend et le frontend, plus
le schéma Drizzle SQLite (`src/db/schema.ts`). Lire `AGENTS.md` (racine et
`shared/AGENTS.md`) avant toute modification.

Depuis la racine : `npm ci` puis `npm run build:shared`.
`npm run typecheck` vérifie tous les consommateurs (`backend`, `frontend` et
`scripts`). Les tests unitaires des schémas et du schéma SQLite sont colocalisés
dans `src/` (`*.test.ts`).

## Organisation

- `src/schemas/` : schémas Zod (`auth`, `account`, `profile`, `publications`,
  `photo-edits`, `comments`, `hashtags`, `friends`, `notifications`,
  `conversations`, `message-write`, `private-messages`, `reports`, `decisions`,
  `password-reset`).
- `src/db/schema.ts` : définition Drizzle des tables, contraintes `CHECK` et
  index SQLite (voir `docs/db/`).

Les consommateurs importent `@2stagram/shared` (et `@2stagram/shared/db` côté
serveur). `dist/` est généré et non versionné.
