# 2stagram

Réseau social en TypeScript avec publications, hashtags, relations, commentaires,
notifications, messagerie et modération. Ce projet est destiné à une évaluation locale
avec des comptes fictifs.

## Lancer l’application

Dans le dossier `2stagram` contenant ce fichier, avec Node 24.15 ou plus récent de
la branche 24, ou Node 26, et npm 11 ou 12, exécuter les deux commandes suivantes.

```sh
npm install
npm start
```

Ouvrir **http://127.0.0.1:4173**. Exemples de comptes préremplis : `instruction_4`
(membre), `scenario_2` (modération) et `dash_1` (administration), avec le mot de
passe commun `motdepasse-dev-2stagram` et l’adresse `<pseudo>@example.com`
(ex. `instruction_4@example.com`). Ne pas exposer cette démo à Internet.

Le premier démarrage prépare la base et les médias dans `data/`. Pour rejouer
la démo plus tard, `npm start` suffit. Ctrl+C arrête le serveur. Pour les MP4,
prévoir ExifTool dans le PATH ou utiliser l’image Docker qui le contient.

## Lancer l’image fournie

Depuis le dossier du fichier image, avec Docker en mode Linux x86-64, exécuter
les commandes suivantes. Le port 4173 doit être libre.

```sh
docker load -i 04-2stagram-image-docker.tar.gz
docker run -d --name deuxstagram -p 127.0.0.1:4173:4173 -v deuxstagram-data:/app/data 2stagram:1.2
```

Ouvrir **http://127.0.0.1:4173**. Utiliser `docker stop deuxstagram` pour arrêter,
puis `docker start deuxstagram` pour reprendre. La base du conteneur reste dans
le volume nommé. Avec le code source seul, la commande de construction est
`docker build --target demo -t 2stagram:1.2 .`.

## Fonctionnalités incluses

- **Publications et médias** : photo (JPEG, PNG, GIF jusqu’à 300 images, WebP)
  et vidéo MP4 jusqu’à 25 Mio, retouche photo (rotation, recadrage, réglages et
  6 filtres), favoris
  privés, repartages avec légende facultative, commentaires et réactions.
- **Profil, recherche et relations** : avatar, bio, modification des identifiants
  et du mot de passe, suppression/anonymisation du compte, barre de recherche
  unifiée (membres et `#hashtags`), liens profil, demandes d’amitié et blocages.
- **Mot de passe oublié** : lien à usage unique valable 10 minutes avec
  révocation atomique des sessions. En démonstration locale, récupérer le lien
  avec `node scripts/boite-demo.mjs <adresse>` (ou `docker exec deuxstagram node
scripts/boite-demo.mjs <adresse>`).
- **Messagerie temps réel et modération** : conversations privées et groupes,
  pièces jointes, badge global de messages non lus, signalements, revue et
  sanctions (avertissement, bannissement avec coupure immédiate de session, levée).

## Documentation

- [Installation et parcours de démonstration](docs/utilisation.md)
- [Contrat HTTP et WebSocket](docs/api/README.md)
- [Schéma SQLite et décisions](docs/db/Readme.md)
- [Outillage et intégration continue](docs/outillage.md)

## Développement

Le mode séparé reste disponible avec `npm run setup`, éventuellement
`npm run db:seed` pour préremplir les dix comptes fictifs, puis `npm run dev`.
Ouvrir http://127.0.0.1:5173 (le backend écoute sur 3000). Les sauvegardes SQLite
(§6.4, fichier cohérent via `db.backup()`, rétention 7 copies par défaut) se
lancent avec `npm run db:backup` et `npm run db:restore -- <fichier.db | --latest>`.
Le mode Compose s’utilise avec `npm run docker:up` et `npm run docker:down` sur
le port 8080 (avec volume séparé `backups`) ; il tourne en `NODE_ENV=production`
sur une base vierge (inscription directe ou exécution de `npm run test:e2e`).
Les données sont distinctes selon le mode.

## Vérifier la base

```bash
npm run check              # format, lint, types, tests, couverture, build
npm run audit:dependencies
npm exec --no -- playwright install chromium
npm run test:smoke         # démarrage navigateur à 360, 768 et 1280 px
```

Le contrôle navigateur utilise le port 4183, ajustable via `SMOKE_PORT`.
`npm test` vérifie les workspaces et l’outillage. Les tests de parcours
s’exécutent avec `npm run test:e2e` sur une instance isolée et accessible sur
http://localhost:8080 avec ExifTool. Les parcours enchaînent inscription,
connexion, profil, publications, hashtags, relations et blocage. Garder les
compteurs d’inscription disponibles pour les trois comptes de test.
Les rapports `coverage/` et `test-results/` sont générés localement.

## Documentation

```bash
npm ci --prefix docs-site
npm run docs:site
npm run docs:dev
```

TypeDoc génère la référence TypeScript dans `docs/api/generated`. Docusaurus
publie les pages de `docs/` et cette référence ; il possède son propre lockfile,
hors workspaces. Le site démarre sur http://localhost:3001.
Régénérer le contrat OpenAPI avec `npm run docs:publications`.

`npm run audit:docs` contrôle les dépendances du site documentaire et
`npm run audit:docs:strict` exécute le contrôle sans exception. Voir
[le suivi](docs/dependances.md).

## Organisation

```text
backend/src/      routes HTTP, services et accès aux données
frontend/src/     écrans React, composants et services HTTP
shared/src/       contrats Zod et schéma Drizzle
scripts/          commandes d'amorçage, développement et documentation
infra/            reverse proxy nginx
tests/            contrôles navigateur et parcours E2E
docs/             utilisation, outillage, périmètre et décisions
```

Les sources backend restent en TypeScript exécuté par Node ; leurs imports
relatifs portent `.ts`. `shared` est compilé avec `tsc`, le frontend avec Vite.

Les règles de contribution sont dans les quatre `AGENTS.md` : racine, frontend,
backend et shared. Les hooks
Husky s'activent lors de `npm ci` si le dossier contient `.git`. Pour une archive,
initialiser le dépôt avec `git init -b main`, puis `npm run prepare`.
Les workflows et les réglages externes à activer sont décrits dans
[docs/outillage.md](docs/outillage.md).
