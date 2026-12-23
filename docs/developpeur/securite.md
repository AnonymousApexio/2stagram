---
title: Sécurité
sidebar_label: Sécurité
sidebar_position: 9
---

La sécurité applicative s'appuie sur la Convention de programmation (référence
OWASP Cheat Sheets) et sur des contrôles automatisés (ESLint security, audits de
dépendances, tests ciblés). Cette page récapitule les mesures en place et les
réflexes attendus lors d'une évolution.

## Authentification et sessions

- Mots de passe hachés avec **argon2id** (mémoire 19 456 Kio, 2 itérations,
  parallélisme 1), jamais stockés ni journalisés en clair.
- Sessions serveur dans SQLite, cookie `2stagram.sid` `httpOnly`,
  `sameSite=lax`, `secure` hors HTTP local, durée 7 jours glissants.
- Révocation immédiate : déconnexion, changement de mot de passe, réinitialisation
  de mot de passe (toutes les sessions du compte), bannissement (sessions HTTP et
  sockets fermés).
- Jeton de réinitialisation à usage unique, valable 10 minutes, stocké haché,
  consommation atomique.
- Limitation de débit sur connexion, inscription, récupération de mot de passe et
  mutations sensibles ; `429` avec `Retry-After`.

## Requêtes et contrôle d'accès

- Protection CSRF/origine sur toutes les mutations : `Origin` autorisé et en-tête
  `X-CSRF-Protection: 1`, types de corps restreints (JSON ou multipart).
- Vérification des droits **sur la ressource** à chaque requête (publication,
  commentaire, conversation, pièce jointe, dossier de modération) ; un
  identifiant deviné ne donne aucun accès.
- Rôles `user`, `moderator`, `admin` contrôlés côté serveur ; les contrôles
  d'interface ne remplacent jamais les permissions backend.
- Validation Zod de toutes les entrées, requêtes SQL paramétrées via Drizzle,
  aucune concaténation de chaîne dans le SQL.
- En-têtes de sécurité : Helmet côté API, CSP stricte (`default-src 'self'`,
  `object-src 'none'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `nosniff` (application et
  Nginx).
- Corps JSON limité à 100 Kio ; erreurs normalisées sans fuite de détail interne.

## Médias et uploads

- Taille maximale 25 Mio par fichier (`MAX_UPLOAD_SIZE_MB`), 26 Mio côté Nginx
  pour l'enveloppe multipart.
- Type réel vérifié par magic bytes (`file-type`), formats acceptés : JPEG, PNG,
  WebP, GIF (jusqu'à 300 images), MP4 ; SVG et WebM refusés.
- Images ré-encodées avec `sharp` (suppression des métadonnées, application des
  retouches côté serveur), MP4 nettoyés avec ExifTool.
- Stockage hors du code sous un nom aléatoire dans `MEDIA_PATH` ; fichiers servis
  uniquement par des routes protégées qui contrôlent les droits.
- Limites et formats documentés dans le contrat API et `docs/db` (la limite GIF
  est une décision assumée, faute de traitement complet).

## Conteneurs et exploitation

- Images non-root (`node`, `nginx`), pile Compose en lecture seule
  (`read_only`, `cap_drop: ALL`, `no-new-privileges`), `tmpfs` dimensionné.
- Frontend Compose lié à `127.0.0.1` ; le mode démo vérifie l'en-tête `Host` et
  n'accepte que `127.0.0.1`/`localhost`. **Ne jamais exposer la démo sur Internet.**
- Secrets uniquement dans `.env` (jamais versionné), généré par `npm run setup`
  avec un `SESSION_SECRET` aléatoire ; `.env.example` documente les variables sans
  valeur sensible. Aucun secret dans les sources, tests, logs ou historique.
- Journaux Pino sans donnée sensible ; les réponses d'erreur n'exposent pas de
  trace interne.

## Dépendances et chaîne d'approvisionnement

- Versions épinglées et lockfiles ; `npm ci` pour reproduire l'installation.
- `npm run audit:dependencies` et `npm run audit:docs` contrôlent les
  vulnérabilités connues ; les exceptions sont documentées, limitées dans le temps
  et testées (`docs/dependances.md`, `scripts/docs-audit-policy.ts`).
- SBOM CycloneDX généré en CI (`npm run sbom`).
- Actions GitHub épinglées par SHA complet, Dependabot pour les mises à jour,
  analyse SonarCloud optionnelle (`SONAR_PROJECT_KEY`, `SONAR_ORGANIZATION`,
  `SONAR_TOKEN`).
- Aucun `npm audit fix --force`, aucun paquet ajouté ou remplacé sans accord
  explicite du responsable technique.

## Réflexes pour une évolution

1. Identifier les données personnelles et les entrées externes touchées.
2. Vérifier les droits sur chaque ressource et chaque rôle, y compris au rejeu
   d'une requête idempotente.
3. Ajouter les tests d'autorisation, de validation et de limites (entrées hostiles,
   chaînes longues, Unicode, double soumission).
4. Mettre à jour le contrat, le schéma BDD et la documentation si nécessaire.
5. Demander une revue sécurité (responsable technique + Scrum Master) pour toute
   modification d'authentification, de permission, d'upload, de tiers sensible ou
   de données personnelles.
