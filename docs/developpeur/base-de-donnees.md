---
title: Base de données
sidebar_label: Base de données
sidebar_position: 7
---

2stagram utilise **SQLite** via `better-sqlite3` et **Drizzle ORM**. Le schéma est
unique et vit dans `shared/src/db/schema.ts` ; il compte **24 tables**, réparties
en 10 domaines, pour 65 décisions de conception consignées dans la documentation
BDD.

## Fichiers et responsabilités

| Élément                        | Emplacement                                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| Schéma Drizzle (source unique) | `shared/src/db/schema.ts`                                                                       |
| Migrations SQL générées        | `backend/drizzle/`                                                                              |
| Configuration `drizzle-kit`    | `drizzle.config.ts`                                                                             |
| Connexion et pragmas           | `backend/src/lib/database.ts` (`openDatabase`, `migrateDatabase`)                               |
| Sauvegardes                    | `backend/src/db/backup.ts`, `scripts/db-backup.ts`, `scripts/db-restore.ts`                     |
| Seed de développement          | `backend/src/db/seed.ts`, `scripts/seed.ts`, `backend/src/db/seed-media.ts`                     |
| Documentation de référence     | [Schéma SQLite](../db/Readme.md) et [décisions de conception](../db/decisions-de-conception.md) |

Le schéma est exporté par le workspace partagé sous `@2stagram/shared/db`. Les
repositories du backend importent les tables depuis ce point d'entrée.

## Domaines et tables

Les 24 tables couvrent :

- **Comptes et sessions** : `users`, `sessions`, `password_reset_tokens`,
  `user_sanctions` ;
- **Publications et médias** : `posts`, `media`, `media_staging`, `saved_posts`,
  `post_hashtags`, `hashtags`, `hashtag_trends`, `post_reactions` ;
- **Commentaires** : `comments`, `comment_reactions`,
  `comment_idempotency_reservations` ;
- **Relations** : `friendships`, `blocks` ;
- **Messagerie** : `conversations`, `conversation_members`, `messages`,
  `message_attachments` ;
- **Notifications et modération** : `notifications`, `reports` ;
- **Idempotence** : `idempotency_reservations`.

La description complète (colonnes, contraintes, index, pièges SQLite, annexe SQL)
se trouve dans [tables-et-contraintes.md](../db/tables-et-contraintes.md) ; le
« pourquoi » de chaque règle est dans
[decisions-de-conception.md](../db/decisions-de-conception.md).

## Connexion et intégrité

`openDatabase(path)` ouvre la base avec les pragmas attendus : mode **WAL**,
clés étrangères activées et `busy_timeout`. `migrateDatabase(db)` applique les
migrations Drizzle au démarrage (`backend/src/server.ts`, `scripts/start.ts`).
Toujours passer par `openDatabase` pour conserver ces réglages.

Les dates sont stockées en texte ISO 8601 UTC avec millisecondes, contrainte
vérifiée par des `CHECK` (`GLOB`) dans le schéma. Les identifiants sont des
entiers ; les contraintes et index portent les préfixes prévus par la convention
(`ck_`, `idx_`, `uq_`).

## Migrations

Toute modification du schéma appartient au périmètre du responsable BDD et doit
être validée avant écriture.

```sh
npm run db:generate -- --name <description-courte>
```

La migration générée est ajoutée dans `backend/drizzle/`. Ne jamais modifier une
migration déjà appliquée ; en créer une nouvelle. Les migrations qui recréent la
table `sessions` doivent préserver `idx_sessions_user_id`. Après une migration :
mettre à jour la documentation BDD, les tests de schéma
(`shared/src/db/schema.test.ts`) et vérifier `npm run check`.

## Seed de développement

```sh
npm run db:seed
```

Le seed crée les dix comptes fictifs (mot de passe `motdepasse-dev-2stagram`),
les publications, médias, hashtags, relations, conversations et dossiers de
modération de démonstration. Il refuse de s'exécuter hors environnement de
développement, écrit d'abord les médias WebP (nommés en UUID) puis la base, et
s'arrête sans écrasement en cas de conflit sur des fichiers existants. La variante
utilisée par `npm start` est appelée automatiquement par `scripts/start.ts` quand
la base est vide.

## Sauvegardes et restauration

Les sauvegardes utilisent `db.backup()` pour produire un fichier cohérent, avec
contrôle d'intégrité et rotation (7 copies par défaut, `BACKUP_RETENTION`).

```sh
npm run db:backup
npm run db:restore -- <fichier.db | --latest>
npm run db:restore -- --latest      # dernière sauvegarde gérée
```

La restauration n'accepte qu'une sauvegarde gérée (nom `2stagram-AAAA…db` dans
le dossier `BACKUP_DIR`) : elle vérifie l'intégrité SQLite et les clés étrangères,
remplace la base de façon atomique, supprime les fichiers `-wal`/`-shm` obsolètes
et réapplique les migrations. Elle **remplace** la base cible sans en faire de
copie préalable : arrêter le serveur et créer une sauvegarde (`npm run db:backup`)
avant toute restauration. En Compose, la base et les sauvegardes vivent dans les
volumes `db`, `media` et `backups` ; voir [Outillage, CI et Docker](../outillage.md)
pour les commandes conteneurisées. La section 6.4 de
[tables-et-contraintes.md](../db/tables-et-contraintes.md) détaille le format et
les règles de rétention.
