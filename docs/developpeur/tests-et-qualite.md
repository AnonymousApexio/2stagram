---
title: Tests et qualité
sidebar_label: Tests et qualité
sidebar_position: 8
---

La qualité repose sur trois niveaux de tests automatisés (Vitest, Playwright
smoke, Playwright E2E) et une chaîne de contrôles statiques exécutés en local et
en intégration continue.

## Tests Vitest

La configuration racine `vitest.config.ts` déclare quatre projets :

| Projet     | Environnement | Périmètre                                                                                                    |
| ---------- | ------------- | ------------------------------------------------------------------------------------------------------------ |
| `backend`  | `node`        | `backend/src/**/*.test.ts` (unitaires) et `backend/tests/integration/**/*.test.ts` (HTTP/BDD avec supertest) |
| `frontend` | `jsdom`       | `frontend/src/**/*.test.{ts,tsx}` avec Testing Library                                                       |
| `shared`   | `node`        | `shared/src/**/*.test.ts` (schémas Zod, schéma Drizzle)                                                      |
| `tooling`  | `node`        | `scripts/**/*.test.ts` (audit documentaire)                                                                  |

- Les tests unitaires et d'intégration sont **colocalisés** à côté du code testé,
  sauf les tests HTTP/BDD réels qui vivent dans `backend/tests/integration/`.
- Un test HTTP ou une vraie base n'est jamais appelé « unitaire ». Les tests
  unitaires isolent leurs dépendances (doubles, fonctions injectées).
- Nommage : `should_X_when_Y` (par exemple
  `should_reject_mutation_when_origin_or_csrf_proof_is_invalid`), assertions
  pertinentes, pas de test vide.
- Ne jamais désactiver un test ni assouplir une assertion pour faire passer une
  implémentation : corriger la cause ou documenter le désaccord.

```sh
npm test                             # tous les projets Vitest
npm run test:watch                   # mode watch
npm run test:coverage                # rapport + seuils
npm test -w @2stagram/backend        # projet backend uniquement
npm test -w @2stagram/frontend       # projet frontend uniquement
```

Rapports générés localement : `coverage/` (texte, `lcov`, `json-summary`).

## Couverture

Vitest avec `@vitest/coverage-v8` couvre `{backend,frontend,shared}/src` et deux
scripts d'outillage. Les seuils sont **70 % de lignes et 70 % de branches par
fichier inclus** (`perFile: true`). La règle d'équipe est plus exigeante que le
seuil global : le code ajouté ou modifié doit être couvert à au moins 70 % et la
couverture globale ne doit pas baisser. Une PR qui ajoute du code métier non testé
est refusée.

## Tests navigateur Playwright

### Smoke navigateur

```sh
npm exec --no -- playwright install chromium
npm run test:smoke
```

`playwright.smoke.config.ts` démarre un serveur Vite preview sur
`http://127.0.0.1:4183` (`SMOKE_PORT` pour changer de port) après un build, puis
vérifie le démarrage de l'application aux largeurs **360, 768 et 1280 px**
(`tests/smoke/*.spec.ts`). Ce contrôle est distinct des parcours E2E métier.

### Parcours E2E

```sh
npm run test:e2e
```

`playwright.config.ts` cible `http://localhost:8080`, soit une instance Compose
(`docker compose up --build -d --wait`). Un seul worker est utilisé, le scénario
d'inscription et de relations étant séquentiel ; le `globalSetup`
(`tests/e2e/prepare-members.ts`) prépare les comptes de test. Les projets sont
`desktop` (Chrome) et `mobile` (Pixel 5). Les scénarios couvrent l'inscription,
l'amitié et les blocages, les messages privés et la publication MP4
(`tests/e2e/*.spec.ts`). ExifTool est requis côté backend pour le MP4 ; les
compteurs d'inscription doivent rester disponibles pour les comptes de test.

## Contrôles statiques

| Outil      | Commande                | Rôle                                                                    |
| ---------- | ----------------------- | ----------------------------------------------------------------------- |
| Prettier   | `npm run format:check`  | Formatage, 80 colonnes                                                  |
| ESLint     | `npm run lint`          | Zéro avertissement ; garde-fous de style, de sécurité et d'architecture |
| TypeScript | `npm run typecheck`     | `shared`, `backend`, `frontend`, outils et site documentaire            |
| Husky      | installé par `npm ci`   | `lint-staged` puis `commitlint` avant chaque commit                     |
| commitlint | `commitlint.config.mjs` | Conventional Commits                                                    |

ESLint vérifie notamment : exports nommés, absence de `console`, promesses non
gérées, hooks React, motifs de sécurité (`eslint-plugin-security`), interdiction de
`fetch` hors de `frontend/src/services/`, de `style` en ligne et de
`dangerouslySetInnerHTML`, et séparation des schémas partagés du code Node.

## Commande de vérification complète

```sh
npm run check
```

Elle enchaîne : `format:check`, `lint`, `typecheck`, `test:coverage`, `build`.
Avant de livrer, exécuter aussi `npm run audit:dependencies` (et `npm run docs:site`
puis `npm run audit:docs` si la documentation change). Rapporter les commandes
réellement exécutées, leurs résultats et leurs limites.

## Intégration continue

Le pipeline GitHub Actions est décrit dans [Outillage, CI et Docker](../outillage.md)
et les workflows `.github/workflows/` :

- `ci.yml` : qualité (`npm ci`, `npm run check`, audit des dépendances, SBOM,
  commitlint, SonarCloud optionnel), Docker (build Compose, test MP4, démarrage et
  contrôle HTTP), smoke navigateur.
- `e2e.yml` : parcours Playwright sur PR labellisée `grand-ajout` ou manuel.
- `docs.yml` : audit documentaire, puis build TypeDoc + Docusaurus sur
  déclenchement manuel.

Les actions sont épinglées par SHA complet et suivies par Dependabot ; les seuils
et réglages de branche GitHub complètent les contrôles locaux. Aucune porte en
échec ne peut être contournée manuellement.
