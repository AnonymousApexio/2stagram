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

Le premier passage a confirmé trois échecs HTTP attendus avant le montage
des routes. Après raccordement, les 870 tests backend et shared passent.
La persistance et le raccordement ont 96,05 % de couverture en lignes et
86,36 % en branches sur les quatre fichiers d’adaptation SQLite et de
composition. La suite globale Windows signale toujours les deux échecs des
tests de l’audit documentaire. L’image Docker reste à construire et à tester.
