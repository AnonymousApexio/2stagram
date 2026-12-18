# Publications — raccordement du #65

Les routes de publication utilisent le cookie de session de l’authentification,
une origine autorisée et l’en-tête `X-CSRF-Protection: 1` pour les mutations.
La session est relue côté serveur et les comptes supprimés ou bannis sont
refusés. Le fil, le détail et le média appliquent la visibilité du compte, les
amitiés acceptées et les blocages. Le détail renvoie `{ post }`.

SQLite attribue l’identifiant du post. Le post, le média et la réservation
d’idempotence sont validés dans la même transaction. Une création concurrente
avec la même clé garde un seul post et un rejeu après suppression renvoie 404.
Une modification exige la version via `If-Match`. Le changement de visibilité
met à jour le compte sans réécrire les posts.

Les médias du #65 sont stockés sous des noms générés dans `MEDIA_PATH`
(`media` par défaut en local). Le backend traite les GIF en WebP et nettoie les
métadonnées du conteneur MP4 via `exiftool`. ExifTool doit être dans le PATH
du backend. L’image Docker déclare le paquet Debian correspondant. Le démarrage
du serveur lance la reprise des fichiers orphelins et des fichiers restés en
staging.

La réponse auteur fournit l’identifiant et le pseudo. `avatarUrl` vaut `null`
en attendant une route de distribution des avatars. Le chemin de stockage
de l’avatar reste interne.

Pour vérifier le raccordement sur SQLite et avec une vraie session :

```powershell
npm.cmd test -- backend/tests/integration/publication-runtime.test.ts backend/tests/integration/publication-claims.test.ts backend/tests/integration/publication-persistence.test.ts
npm.cmd run docs:publications
```

## Vérifier ExifTool dans l’image du backend

Depuis la racine du dépôt, après la préparation du fichier `.env` :

```sh
docker compose build backend
docker compose run --rm --no-deps -T --volume "./tests:/app/tests:ro" backend node tests/docker/publication-mp4.mjs
```

Le test utilise une vidéo de deux images générée pour ce contrôle. Il appelle
le même traitement que la route de publication et vérifie que le titre est
supprimé et que les données vidéo restent identiques. Il échoue si ExifTool
est absent. Le répertoire des tests est monté en lecture seule.

Avec Node 24, le workspace partagé compilé et ExifTool disponible dans le
PATH, le même test se lance hors conteneur avec
`node tests/docker/publication-mp4.mjs`.
