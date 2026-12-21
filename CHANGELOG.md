# Changelog

Ce fichier recense les changements notables du projet.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

## [Unreleased]

### Ajouté

- Recherche et synchronisation des hashtags des publications (#33, #24).
- Gestion des publications avec stockage SQLite, contrôle de visibilité,
  traitement des médias et création idempotente (#65).
- Installation reproductible des outils avec versions épinglées.
- Contrats et règles de visibilité des commentaires et réactions (#32).
- Points d'entrée minimaux React et Express.
- Configurations Docker, nginx, CI, qualité et documentation.
- Vérifications de démarrage HTTP et navigateur.
- Schéma Drizzle du socle (`users`, `sessions`, `password_reset_tokens`,
  `user_sanctions`), première migration, connexion SQLite avec ses pragmas,
  purge synchrone des sessions d'un compte et seed de développement (#61).
- Variables de la charte graphique et composants de base du frontend :
  bouton, champ de formulaire, mise en page et états chargement, vide et
  erreur (#63).
- Fil paginé et actualisation des publications (#26, #65).
- Client API commun (préfixe, cookie de session, en-tête CSRF, erreurs lues
  par code, redirection sur 401) et routage avec pages publiques, pages
  protégées par la session et page 404 (#63).
- Écrans d'inscription et de connexion, vérification de la session et
  déconnexion (#64).
- Routes d’inscription, de connexion, de consultation de la session et de
  déconnexion avec stockage des sessions dans SQLite (#62).
- Tables des publications et des médias (`posts`, `media`, `media_staging`,
  `saved_posts`, `comments`, `post_reactions`, `comment_reactions`,
  `hashtags`, `post_hashtags`, `hashtag_trends`), leur migration et leurs
  données dans le seed de développement (#61).
- Tables du social et de la messagerie (`blocks`, `friendships`,
  `conversations`, `conversation_members`, `messages`, `message_attachments`),
  leur migration et leurs données dans le seed de développement (#61).
- Tables de la modération et de l'idempotence (`reports`, `notifications`,
  `idempotency_reservations`), leur migration et leurs données dans le seed
  de développement : le schéma compte les 23 tables de la documentation (#61).

### Modifié

- Documentation BDD v4.9 (#61) : e-mail obligatoire, formats des médias
  et index des réactions aux commentaires et des notifications.
- Runtime Node 24 natif pour toutes les actions de CI, documentation et E2E,
  avec versions épinglées par SHA.
- Périmètre du socle relié au plan du projet, sept portes alignées sur la
  convention et alternatives HTTP explicitées dans l'ADR.
- Consolidation des PR de configuration sur le squelette TypeScript : anciennes
  commandes conservées, exclusions SQLite/médias et contrôles ESLint repris.
- Documentation du pipeline alignée sur les workflows et l'amendement 0001.
- Docker attend le contrôle qualité ; rapports conservés en cas d'échec,
  actions épinglées et audit documentaire exécuté sur toutes les PR.
- Couverture des points d'entrée et classification des tests HTTP en intégration.
- Garde-fous ESLint frontend et séparation des états dans les instructions.
- Amendement 0001 adopté : propriété des états, classification des routes et
  exception CSS limitée au futur aperçu de retouche.
- Audit documentaire quotidien et génération limitée à 10 minutes en CI.

### Corrigé

- Seed de développement : les médias et la pièce jointe portent des noms UUID
  en `.webp`, comme le stockage des publications, et leurs images sont
  écrites dans `MEDIA_PATH` ; avant, chaque média semé renvoyait une erreur
  500 (#86).
- Dépendances vulnérables du 23 octobre 2026 mises à jour (proxy-addr, sharp,
  vite, vitest, markdown-it) et overrides documentaires `tinypool` et
  `postcss-selector-parser`, faute de correctif dans Docusaurus.
- Réponses HTTP 415 pour les formats non pris en charge et 400 pour les corps
  compressés invalides, au lieu d'une erreur serveur 500 générique.
- Commandes annoncées sans outil installé ou configuration associée.
- Exclusion Git trop large de `db/`, qui masquait aussi les futurs schémas source.
- Installation Husky dans un dépôt Git et consignes par périmètre.

### Sécurité

- Mise à jour de Vite en 8.3.7 pour corriger GHSA-p4f5-76q4-ffq7.
- Correction de GHSA-67mh-4wv8-2f99 : remplacement ciblé d'esbuild 0.18.20
  par 0.25.12 dans l'ancien chargeur de Drizzle Kit, avec lockfile et
  autorisations d'installation alignés. Drizzle Kit reste sur sa version stable.
- Remplacement de l'action Sonar v5 signalée vulnérable par la version 8.2.1,
  avec retrait de sa dépendance à une action de cache Node 20.
- Mise à jour des dépendances vulnérables : multer 2.4.0, brace-expansion,
  fast-uri et ip-address pour l'application ; image-size 2.0.4,
  serialize-javascript 7.1.2, brace-expansion, fast-uri et
  http-cache-semantics pour la documentation. L'avis `braces`, sans correctif
  publié, est accepté temporairement ; voir plus bas.
- Acceptation temporaire des deux avis `image-size` pour la documentation,
  jusqu'au 2026-10-10 à 00:00 (heure de Paris, borne exclue), avec contrôle des
  causes, expiration automatique, tests et rapport npm complet. Ces avis sont
  corrigés ; l'acceptation est remplacée par celle de l'avis `braces`, sans
  correctif publié, jusqu'au 2027-01-01 à 00:00 (heure de Paris, borne exclue)
  par l'[amendement 0002](docs/amendement-0002.md). Les vulnérabilités restent
  présentes ; voir le [suivi des dépendances](docs/dependances.md).

[Unreleased]: https://github.com/AnonymousApexio/2stagram/compare/main...fix/consolider-prs
