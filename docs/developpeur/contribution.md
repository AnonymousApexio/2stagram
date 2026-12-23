---
title: Contribution
sidebar_label: Contribution
sidebar_position: 10
---

Le processus de contribution reprend la Convention de programmation de l'équipe
et les règles des `AGENTS.md`. L'objectif : aucune ligne de code métier sans
cadrage validé, aucune fusion sans Pull Request ni pipeline vert.

## Cycle de vie d'une fonctionnalité

1. **Documentation préalable** : problème résolu, critères d'acceptation, routes ou
   modules concernés, cas limites identifiés, niveau de sensibilité
   sécurité/données personnelles.
2. **Alignement avec l'équipe** : pôle opposé (frontend/backend), design UI/UX,
   admin BDD si le schéma change, DevOps si une nouvelle dépendance
   d'infrastructure est introduite.
3. **Présentation au Scrum Master** avec la liste des dépendances (fonctionnalités,
   ressources externes, décisions non prises).
4. **Validation de la forme par le Tech Lead** : découpage, approche technique,
   impact architecture, points de sécurité et de performance.
5. **Développement** : tests d'abord (rouges constatés), implémentation minimale,
   tests verts, puis Pull Request.

## Branches et commits

- Ne jamais travailler directement sur `main`.
- Nom de branche : `type/sujet-en-kebab-case`, par exemple `feat/fil-pagine`,
  `fix/timeout-paiement`, `docs/aligner-readme`, `chore/setup-devops`,
  `security/...`.
- Commits en **Conventional Commits** : `type(portée): résumé à l'impératif`
  (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `security`…). commitlint
  vérifie les commits de la PR en CI.
- Une branche par fonctionnalité ou tâche, durée de vie courte, supprimée après
  fusion.

## Pull Request

Le gabarit `.github/pull_request_template.md` demande :

- contexte, besoin et lien vers la fiche validée ;
- cadrage (critères, contrat, approche validés ; tests backend approuvés avant code) ;
- changements et cas limites traités ou écartés avec justification ;
- commandes réellement exécutées, preuve rouge → vert pour le backend métier,
  `npm run check`, couverture du code modifié ≥ 70 % et couverture globale stable
  ou en hausse ;
- captures aux largeurs 360/768/1280 px pour un changement d'interface ;
- impact sécurité et relecteurs requis ;
- documentation, contrats, ADR et changelog mis à jour ;
- taille : **400 lignes de code au plus** hors fichiers générés et lockfiles, sauf
  exception justifiée et validée par le Tech Lead.

Une PR non terminée reste en **brouillon**. Elle porte le(s) label(s) de son
périmètre ; le label **`grand-ajout`** déclenche les parcours E2E Playwright
lorsqu'elle touche une intégration externe, un changement de schéma, un contrat
d'API, un flux critique ou une refactorisation transverse.

## Portes de qualité

Aucune fusion sans :

1. build et typage valides ;
2. tests unitaires et d'intégration verts ;
3. couverture suffisante (70 % par fichier, sans baisse globale) ;
4. analyse statique : Prettier, ESLint, audit des dépendances, SonarCloud si actif ;
5. revue humaine par les responsables concernés (Tech Lead ; Admin BDD pour la
   BDD ; DevOps pour CI/infra ; design pour la maquette ; Scrum Master et Tech Lead
   en revue sécurité pour auth, permissions, upload, données personnelles) ;
6. tests E2E pour un `grand-ajout`.

Les checks distants, approbations et protections de `main` complètent les contrôles
locaux ; ils ne sont pas simulés dans le dépôt.

## Conventions de code

- TypeScript strict, pas de `any`, `@ts-ignore`, `@ts-nocheck` ni d'assertion
  masquant une erreur.
- Identifiants en anglais, acronymes traités comme des mots, booléens `is`/`has`/
  `can`, unités explicites, collections au pluriel, exports nommés.
- Fichiers en kebab-case (hors composants et hooks React), tests nommés
  `should_X_when_Y`, commentaires techniques et TSDoc en anglais, documentation
  fonctionnelle et interface en français.
- Fonctions courtes (~50 lignes), 3 niveaux d'imbrication, 4 paramètres, 400 lignes
  par fichier : justifier tout dépassement en revue.
- Ne pas modifier une dépendance, le schéma ou les migrations sans validation ;
  ne jamais désactiver un test ni affaiblir une assertion.

## Documentation

Toute fonctionnalité met à jour ce qui la concerne :

- `docs/developpeur/` pour les guides développeur ;
- `docs/api/README.md` et le contrat OpenAPI (`npm run docs:publications`) pour
  l'API ;
- `docs/db/` et le schéma pour la base ;
- un ADR dans `docs/adr/` pour une décision structurante ;
- `CHANGELOG.md` (format Keep a Changelog) pour les changements notables ;
- `README.md` ou la documentation utilisateur si l'usage change.

Le site documentaire se vérifie avec :

```sh
npm ci --prefix docs-site
npm run docs:site
npm run audit:docs
```

## Vérifications avant de demander une revue

```sh
npm run check
npm run audit:dependencies
npm run test:smoke          # si l'interface change
```

Terminer par un compte rendu : résultat, fichiers créés ou modifiés, commandes
exécutées, limites connues. Les hooks Husky (`lint-staged`, `commitlint`) locaux
ne remplacent pas ces vérifications.
