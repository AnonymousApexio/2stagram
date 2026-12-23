---
title: API et temps réel
sidebar_label: API et temps réel
sidebar_position: 6
---

Toutes les routes applicatives sont montées sous **`/api/v1`**. Le contrat de
référence, route par route, est maintenu dans
[le contrat HTTP et WebSocket](../api/README.md) ; cette page synthétise les
conventions transverses utiles au développement.

## Format des échanges

- Requêtes et réponses en JSON (`Content-Type: application/json`), sauf uploads en
  `multipart/form-data`.
- Validation systématique par les schémas Zod de `@2stagram/shared`, côté serveur
  comme côté client.
- Format d'erreur unique :

```json
{
  "code": "CODE_STABLE",
  "message": "Message lisible",
  "details": null
}
```

Les clients se basent sur `code` (par exemple `CSRF_REJECTED`, `RATE_LIMITED`,
`VALIDATION_ERROR`, `NOT_FOUND`). Le détail des codes par route figure dans le
contrat et dans l'OpenAPI généré.

## Authentification et session

- Cookie de session `2stagram.sid` : `httpOnly`, `sameSite=lax`, `secure` en
  production hors HTTP local, durée de 7 jours glissants.
- Sessions stockées en SQLite et révocables (déconnexion, changement de mot de
  passe, réinitialisation, bannissement).
- Routes publiques : inscription, connexion, session courante, mot de passe
  oublié et réinitialisation.
- Routes protégées : session valide obligatoire, vérification des droits sur la
  ressource à chaque appel (un identifiant d'URL ne suffit jamais).
- Rôles : `user`, `moderator`, `admin` (les routes `/api/v1/moderation/*`
  vérifient le rôle à chaque requête).

## Mutations

- **Origine et CSRF** : toute méthode autre que `GET`, `HEAD` et `OPTIONS` exige
  un en-tête `Origin` correspondant à une origine autorisée et l'en-tête
  `X-CSRF-Protection: 1`. Le client `apiRequest` l'ajoute automatiquement.
- **Type de corps** : `application/json` (limite 100 Kio) ou `multipart/form-data`
  pour les fichiers (limite 25 Mio par défaut, 26 Mio côté Nginx).
- **Limitation de débit** : valeurs par défaut pour l'authentification dans
  `auth-routes.ts` (connexion 6 / 10 min, inscription 3 / 10 min, oubli 3 / 10 min,
  réinitialisation 6 / 10 min) et limiteurs par utilisateur sur les mutations
  sensibles. Un `429` renvoie `Retry-After`.
- **Idempotence** : les créations concernées (publications, commentaires,
  repartages, messages) attendent une clé `Idempotency-Key`. Réutiliser la même clé
  uniquement pour réessayer la même opération ; le serveur rejoue la réponse
  initiale ou renvoie un conflit si la cible ou le contenu diffère.

## Listes et pagination

Les listes paginées renvoient un curseur `nextCursor` (valeur nulle en fin de
liste). Pour la page suivante, retransmettre `cursor=<nextCursor>` avec le même
compte et les mêmes filtres. Ne pas fabriquer ni trier les curseurs côté client.

## Temps réel (Socket.IO)

Le serveur Socket.IO est attaché au même serveur HTTP (`attachLiveUpdates`).

- **Transport** : WebSocket uniquement, même origine obligatoire.
- **Authentification** : la session HTTP est reprise lors de la poignée de main ;
  une session absente, expirée ou révoquée est refusée.
- **Limite** : 10 connexions simultanées par utilisateur.
- **Événements émis** (aucun ne transporte de contenu privé) :

| Événement              | Signification                                                                    | Réaction du client                                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `conversation:changed` | Une conversation ou ses messages ont changé pour ce membre                       | Invalide `['private-messages', viewer]`                                                                               |
| `notification:created` | Une nouvelle notification ou un changement relationnel est disponible            | Invalide `notifications` et `relations`                                                                               |
| `access:changed`       | Les droits d'accès d'un membre ont changé (blocage, sanction, rôle, suppression) | Réinitialise les requêtes `private-messages`, `notifications`, `relations`, `profile`, `posts`, `members`, `hashtags` |

- Le serveur décide des destinataires à chaque opération réussie selon
  l'appartenance et les blocages. Une réinitialisation de mot de passe ou une
  décision de modération peut déconnecter immédiatement les sockets concernés.
- Après reconnexion, le client relit les données par HTTP : les événements ne sont
  qu'un signal d'invalidation, jamais une source de vérité.

## Contrats générés

```sh
npm run docs:publications   # régénère docs/api/publication.openapi.json depuis Zod
npm run docs:api            # régénère la référence TypeScript TypeDoc
```

Le contrat OpenAPI est publié avec le site documentaire sous forme de fichier
`docs/api/publication.openapi.json` et la référence TypeScript dans
`docs/api/generated/` (copiée dans `docs-site/static/reference/` par
`npm run docs:site`).
