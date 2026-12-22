# Documentation technique et contrat d'API

`npm run docs:api` génère la référence **TypeScript avec TypeDoc** dans
`docs/api/generated/`, à partir des exports et de leurs commentaires TSDoc.
Elle est accessible dans le site de documentation, rubrique Référence TypeScript.

## Contrat HTTP

`npm run docs:publications` génère le fichier
`docs/api/publication.openapi.json` depuis les schémas Zod partagés.
Les routes documentées utilisent le préfixe `/api/v1`. Le proxy Vite et
nginx conservent ce préfixe. L’authentification est montée séparément sous
`/api/v1/auth`.

Pour une liste paginée, transmettre le `nextCursor` renvoyé par le serveur
dans le paramètre `cursor`. Une valeur nulle indique la fin de la liste.
Conserver le même compte et les mêmes filtres.

| Action                              | Méthode et chemin sous `/api/v1`                                |
| ----------------------------------- | --------------------------------------------------------------- |
| Demander / valider une récupération | `POST /auth/forgot-password`, `/auth/reset-password`            |
| Consulter le fil                    | `GET /posts`                                                    |
| Enregistrer / lister ses favoris    | `PUT/DELETE /posts/{postId}/saved`, `GET /users/me/saved-posts` |
| Repartager / lister ses repartages  | `POST /posts/{postId}/reshares`, `GET /users/me/reposts`        |
| Consulter les notifications         | `GET /notifications`                                            |
| Lister les conversations / non-lus  | `GET /conversations`, `GET /conversations/unread-count`         |
| Lire leur historique                | `GET /conversations/{conversationId}/messages`                  |
| Envoyer un texte ou un fichier      | `POST /conversations/{conversationId}/messages`                 |
| Marquer la conversation comme lue   | `POST /conversations/{conversationId}/read`                     |
| Déposer un signalement              | `POST /reports`                                                 |
| Consulter les dossiers en attente   | `GET /moderation/reports`                                       |
| Examiner un signalement en attente  | `GET /moderation/reports/{reportId}`                            |

Le repartage exige une session, une origine autorisée, la protection CSRF,
une clé `Idempotency-Key` et un objet JSON vide ou contenant une légende
facultative (`caption`). Réutiliser la même clé uniquement pour réessayer la
même opération. Le serveur vérifie les droits à chaque tentative, y compris au
rejeu.

## Commentaires et réponses

Envoyer un objet JSON avec `content` (1 à 2 200 caractères) et éventuellement
`parentId` sur `POST /api/v1/posts/{postId}/comments`. La requête nécessite
une session, une origine autorisée, `X-CSRF-Protection: 1` et une
`Idempotency-Key`. Réutiliser la même clé uniquement pour le même envoi.

La première création renvoie 201. Pendant 24 heures, une requête identique
du même membre renvoie 200 et le commentaire s’il reste accessible. Un autre
contenu ou une autre cible avec cette clé renvoie 409. Un parent accessible
sur une autre publication renvoie 422. Une publication devenue inaccessible
renvoie 404, y compris au rejeu. L’écriture reste désactivée sur une ancienne
base sans la migration D65.

## Synchronisation

Le serveur Socket.IO reprend la session HTTP et vérifie l’origine. Les signaux
`conversation:changed`, `notification:created` et `access:changed` ne transportent
aucun contenu privé. Le client relit les ressources via les routes protégées.
Les destinataires des signaux de conversation sont calculés à chaque opération
selon l’appartenance et les blocages. La reconnexion déclenche une nouvelle
lecture des listes et des compteurs.

## Modération

Le dépôt de signalement est ouvert aux membres. Les routes de décision, de
consultation et de levée sous `/api/v1/moderation` vérifient le rôle à chaque
appel. Une décision vise l’auteur de la cible du dossier (ou de sa preuve figée
si le contenu a été supprimé après signalement), jamais un identifiant de compte
choisi par le client. Les décisions et notifications associées sont enregistrées
dans la même transaction. Le bannissement révoque les sessions HTTP et ferme
immédiatement les connexions Socket.IO actives du compte.
