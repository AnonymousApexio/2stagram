---
title: Installation et parcours de démonstration
sidebar_label: Démonstration locale
sidebar_position: 2
---

# Installation et parcours de démonstration

## Démarrer en local

Depuis le dossier `2stagram`, utiliser Node 24 (24.15 ou plus récent de la branche 24)
ou Node 26 avec npm 11 ou 12. ExifTool est nécessaire pour les vidéos MP4. Better-sqlite3 peut demander l'installation de Visual Studio et de **Desktop development with C++**, **C++ CMake tools for Window**, **Windows 11 SDK**, **MSVC v143 - VS 2022 C++ x64/x86 build tools**

```bash
npm install
npm start
```

Ouvrir http://127.0.0.1:4173. Le démarrage initialise dix comptes fictifs si
la base est vide (`instruction_4` membre, `scenario_2` modération, `dash_1`
administration ; mot de passe commun : `motdepasse-dev-2stagram` ; adresse
`<pseudo>@example.com`, par exemple `instruction_4@example.com`) et conserve
les données dans `data/`. Arrêter avec Ctrl+C. La prochaine fois, relancer
uniquement `npm start`.

Pour lancer avec Docker (ExifTool inclus) :

```bash
docker build --target demo -t 2stagram:1.2 .
docker run -d --name deuxstagram -p 127.0.0.1:4173:4173 -v deuxstagram-data:/app/data 2stagram:1.2
```

## Profil, retouche et récupération de mot de passe

- **Retouche photo** : depuis **Publier** (ou **Modifier** sur une publication
  existante), sélectionner un JPEG, PNG ou WebP puis cliquer sur **Retoucher**
  (rotation, recadrage, réglages luminosité/contraste/saturation et 6 filtres).
- **Favoris et repartages** : enregistrer une publication puis retrouver ses
  listes privées dans **Enregistrements**, **Mes repartages** ou via les onglets
  de **Mon profil** (**Publications**, **Enregistré**, **Mes republications**).
  Les repartages acceptent une légende facultative modifiable par leur auteur.
- **Compte et confidentialité** : depuis **Mon profil → Modifier mon profil**,
  gérer l’avatar (2 Mio max), le pseudo, l’e-mail, le téléphone, le changement
  de mot de passe ou la suppression irréversible du compte.
- **Mot de passe oublié** : depuis la page de connexion, cliquer sur **Mot de
  passe oublié ?**, saisir l’adresse e-mail d’un compte (par exemple
  `instruction_4@example.com` ou un compte créé localement) puis récupérer le
  lien à usage unique (valable 10 minutes) avec `node scripts/boite-demo.mjs <adresse>` (ou `docker exec deuxstagram node scripts/boite-demo.mjs <adresse>`). La réinitialisation révoque toutes les sessions actives du compte.
- **Navigation et recherche** : la barre de recherche en haut cherche à la fois
  les membres et les hashtags (ou uniquement les hashtags avec le préfixe `#`).
  Cliquer sur l’avatar ou le pseudo d’un auteur ouvre son profil, avec les
  actions d’amitié et de blocage directement accessibles.

## Tester à deux comptes

Ouvrir deux profils de navigateur distincts pour conserver les sessions séparées.

1. Créer deux comptes. Avec le premier, choisir **Publier**, ajouter une photo
   avec la légende « Balade #été » et ouvrir le hashtag depuis le fil.
2. Avec le second, ouvrir la publication pour voter ou la repartager.
   Le repartage reprend le média d’origine. Si le premier compte le supprime,
   le repartage affiche « Publication indisponible » après actualisation.
3. Dans **Membres**, rechercher le pseudo du premier compte et envoyer une
   demande d’amitié. Avec le premier compte, ouvrir **Notifications**, puis
   accepter la demande dans **Amis**.
4. Dans **Paramètres**, choisir **Réserver à mes amis** et confirmer.
   La visibilité s’applique aux publications passées et futures.
5. Avec le premier compte, bloquer le second depuis **Amis**. Actualiser la
   publication avec le second compte pour vérifier la perte d’accès.
   Débloquer le compte ne rétablit pas l’amitié.

## Notifications et messages

Les mises à jour de la messagerie et des notifications arrivent par Socket.IO.
Les données sont relues auprès de l’API après reconnexion. Dans **Messages**,
rechercher un membre via **Nouvelle conversation** ou sélectionner plusieurs
invités via **Nouveau groupe**. Une invitation respecte les blocages et le
réglage de chaque membre. Le créateur gère le nom et le retrait des membres.

Envoyer soit un texte, soit une pièce jointe. Les images JPEG, PNG, GIF et WebP
et les vidéos MP4 sont limitées à 25 Mio. Les fichiers SVG et WebM sont refusés.
**Marquer comme lu** vise le dernier message visible. En cas de coupure,
vérifier l’historique avant de renvoyer. Chacun peut supprimer ses messages.

## Signalements et modération

Depuis un autre profil, une publication ou un commentaire, sélectionner
**Signaler** et préciser le motif. Les modérateurs et administrateurs peuvent
consulter la file dans **Modération** et classer un dossier sans suite,
avertir ou bannir le membre concerné. Une décision visant un compte
nécessite un motif et une confirmation. Pour annuler une sanction, ouvrir
**Sanctions actives**. Les sessions fermées ne sont pas restaurées.

## Commentaires

- Sur le détail d’une publication, envoyer un commentaire ou répondre à un
  commentaire existant. Les réponses restent regroupées sous le commentaire
  initial. L’auteur peut modifier ou supprimer son texte. En cas d’échec,
  le brouillon reste disponible tant que le formulaire est ouvert.
