# Changelog

Ce fichier recense les changements notables du projet.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

## [Unreleased]

### Ajouté

- Récupération du mot de passe par lien à usage unique valable dix minutes
  (`POST /api/v1/auth/forgot-password` et `POST /api/v1/auth/reset-password`),
  révocation atomique des sessions, boîte de démonstration locale opérateur et
  adaptateur HTTPS configurable (#51).
- Recherche unifiée des membres et hashtags depuis la barre d’accueil, liens
  vers le profil depuis les publications, commentaires et notifications,
  compteur global des messages non lus (`GET /api/v1/conversations/unread-count`),
  onglets de profil (« Publications », « Enregistré », « Mes republications »)
  et confirmation avant de quitter un groupe (#52).
- Photo de profil, modification des identifiants et du mot de passe, fermeture
  du compte avec anonymisation et révocation des sessions.
- Recadrage, rotation, filtres et réglages d’image sur les publications.
- Enregistrements privés et liste des repartages avec légende facultative.

- Conversations privées et groupes, gestion des membres, transmission du rôle
  de créateur, lecture explicite, suppression et pièces jointes protégées.
- Actualisation par Socket.IO des conversations et des notifications.
- Signalement des publications, commentaires et profils. Classement des
  dossiers, avertissements, bannissements et levées de sanction.
- Retrait d’un repartage par son auteur, sans supprimer l’original.
- Liste privée des notifications, compteur et lecture individuelle.
- Votes sur les publications et les commentaires avec compteurs partagés.

- Acceptation, refus, annulation, retrait et blocage bilatéral (#44, #27).
- Envoi des demandes avec notification unique et quota configurable (#44).
- Listes paginées des amis, demandes et blocages (#44, #27).
- Contrats des relations et contrôle des rôles des demandes (#44, #27).
- Profil public et recherche de membres avec filtrage des accès (#30, #23).
- Lecture et modification du profil de session (#30, #23).
- Contrats du profil et pagination commune aux publications (#30, #23).
- Recherche, tendances sur sept jours et pagination des publications par
  hashtag avec synchronisation des légendes (#33, #24, #26).
- Consultation du profil public sans coordonnées (#23, #30).
- Galerie du profil avec pagination et accès selon la session (#23).
- Recherche paginée de membres par début de pseudo (#23, #30).
- Modification de la bio, de la visibilité et des invitations par le propriétaire (#23, #30).
- Listes paginées des amis, demandes reçues, envois et blocages (#27, #44).
- Gestion des demandes, retrait confirmé et blocages réversibles (#27, #44).
- Actions relationnelles depuis la recherche, vérification des demandes croisées et reprise après limitation (#27, #44).
- Gestion des publications avec stockage SQLite, contrôle de visibilité,
  traitement des médias et création idempotente (#65).
- Installation reproductible des outils avec versions épinglées.
- Création et lecture des commentaires et réponses, modification, suppression
  et réactions (#32). Une réservation SQLite de 24 heures par membre évite
  les doublons en cas de nouvel essai du même envoi (D65).
- Points d'entrée minimaux React et Express.
- Configurations Docker, nginx, CI, qualité et documentation.
- Vérifications de démarrage HTTP et navigateur.
- Schéma Drizzle du socle (`users`, `sessions`, `password_reset_tokens`,
  `user_sanctions`), première migration, connexion SQLite avec ses pragmas,
  purge synchrone des sessions d'un compte et seed de développement (#61).
- Variables de la charte graphique et composants de base du frontend :
  bouton, champ de formulaire, mise en page et états chargement, vide et
  erreur (#63).
- Détail protégé et retrait des publications devenues privées (#26, #65).
- Paramètres de visibilité des publications avec confirmation (#65, #86).
- Suppression confirmée par l’auteur et gestion des conflits (#12, #65).
- Création de publications avec reprise du même envoi (#22, #65).
- Modification du média et de la légende réservée à l’auteur (#12, #65).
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
  de développement. Cette étape portait le schéma à 23 tables (#61).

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

- Au retour dans le fil ou une galerie de hashtag, attendre la vérification
  des droits avant de montrer les anciennes publications.

- L’audit documentaire retrouve npm sous Windows quelle que soit la casse
  de la variable d’environnement.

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
