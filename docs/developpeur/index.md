---
title: Guide du développeur
sidebar_label: Vue d'ensemble
sidebar_position: 1
---

Cette section rassemble la documentation technique destinée aux développeuses et
développeurs qui reprennent ou font évoluer 2stagram. Elle complète les documents
de référence existants (contrat d'API, schéma de base de données, outillage,
ADR) sans les dupliquer.

## Par où commencer

| Besoin                                               | Page                                             |
| ---------------------------------------------------- | ------------------------------------------------ |
| Installer le projet et lancer les différents modes   | [Démarrage et modes d'exécution](./demarrage.md) |
| Comprendre l'organisation générale et les flux       | [Architecture](./architecture.md)                |
| Modifier l'API, les services ou la persistance       | [Backend](./backend.md)                          |
| Modifier un écran, un composant ou un hook           | [Frontend](./frontend.md)                        |
| Appeler une route ou émettre un événement temps réel | [API et temps réel](./api-temps-reel.md)         |
| Toucher au schéma, aux migrations ou aux sauvegardes | [Base de données](./base-de-donnees.md)          |
| Écrire ou lancer des tests, contrôler la qualité     | [Tests et qualité](./tests-et-qualite.md)        |
| Comprendre les protections mises en place            | [Sécurité](./securite.md)                        |
| Ouvrir une branche, une PR, respecter les règles     | [Contribution](./contribution.md)                |

## Documents de référence

- [Contrat HTTP et WebSocket](../api/README.md) : routes `/api/v1`, format d'erreur,
  idempotence, synchronisation temps réel.
- [Schéma SQLite](../db/Readme.md) : 24 tables, contraintes, décisions de conception.
- [Outillage, CI et Docker](../outillage.md) : contrôles locaux, workflows GitHub
  Actions, images et pile Compose.
- [Suivi des dépendances](../dependances.md) : politique d'audit et exceptions.
- [Décisions d'architecture](../adr/0001-typescript.md) : TypeScript, installation
  reproductible, Express, sessions, SQLite/Drizzle et chaîne d'upload.
- [Parcours de démonstration](../utilisation.md) : prise en main fonctionnelle.

## Règles de travail

Les règles de contribution sont réparties dans quatre fichiers `AGENTS.md` :
racine, `backend/`, `frontend/` et `shared/`. Elles cumulent les exigences de la
Convention de programmation de l'équipe :

- TypeScript strict, aucun `any`, aucun `@ts-ignore` ni `@ts-nocheck`.
- Identifiants en anglais, commentaires techniques et TSDoc en anglais,
  documentation fonctionnelle et interface en français.
- Exports nommés, fonctions courtes, fichiers en kebab-case (hors composants et
  hooks React).
- Tests unitaires nommés `should_X_when_Y`, couverture minimale de 70 % lignes et
  branches par fichier inclus.
- Branche `type/sujet-en-kebab-case`, commits Conventional Commits, Pull Request
  obligatoire avec revue humaine et pipeline vert.

Le détail opérationnel (workflow proposition → validation → tests rouges → code →
tests verts) est dans `backend/AGENTS.md`; les règles de rendu et d'accessibilité
sont dans `frontend/AGENTS.md`.
