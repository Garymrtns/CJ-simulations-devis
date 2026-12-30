# Notifications CODIR

À chaque saisie validée dans L'Application - Chez Jeannette, un e-mail récapitulatif part vers les membres du CODIR concernés. Ces e-mails d'information **s'ajoutent** aux envois existants : le devis PDF envoyé à la personne « Émis par » (devis.js) ne change pas.

Aperçu de tous les modèles (données fictives) : `node scripts/apercu-notifications.mjs apercu.html`.

## Qui reçoit quoi

| | |
|---|---|
| Expéditeur | admin@chezjeannette.fr (`NOTIF_EXPEDITEUR`) |
| Destinataires | gary@, alexandre@, josephine@chezjeannette.fr (`NOTIF_DESTINATAIRES`, séparées par des virgules) |
| « Répondre à » | la personne qui a fait la saisie |
| Coupure générale | `NOTIF_ACTIVE=non` |

Les identifiants Microsoft 365 sont ceux du simulateur (`M365_TENANT_ID`, `M365_CLIENT_ID`, `M365_CLIENT_SECRET`).

## Types d'e-mails

Devis créé · Nouveau prospect chaud · Prospect chaud modifié · Nouvelle arrivée · Arrivée prévue modifiée · Transfert de chambre · Séjour modifié (prolongation, changement de type, passage en permanent) · Départ · Arrivée annulée · Saisie incomplète (alerte quand Notion a cessé de répondre en cours d'enregistrement).

Objet : `[CJ] <type> · <personne(s)> · <maison, chambre> · <date ou montant>`, pour trier et rechercher facilement dans Outlook.

Corps : pastille du type, phrase d'une ligne, « Saisi par X, le … · journal n° … », tableau de ce qui a été enregistré (ou avant → après pour une modification, les valeurs changées surlignées), points « À savoir », boutons vers les pages Notion.

## Règles

- Un e-mail par saisie validée ; un couple = un seul e-mail.
- Envoyé **après** l'écriture du journal SAISIES COMMERCIALES.
- Un échec d'envoi ne bloque jamais la saisie : `envoieNotification` ne lève pas d'erreur et renvoie `{envoye, motif}`, que l'appelant inscrit dans le journal avec `proprietesJournal`.
- Pas de date de naissance, téléphone, e-mail ou adresse des personnes dans l'e-mail (filtre automatique sur le nom du champ). Les motifs détaillés de départ ou d'annulation restent dans Notion.
- Vocabulaire : colocataire / habitant, maison (jamais « résident », « établissement »).

## Devis

Module Devis (netlify/functions/devis.js) : après la création de la ligne DEVIS / SIMULATIONS et l'envoi habituel du PDF à la personne « Émis par », un e-mail « Devis créé » part au CODIR. Il est construit à partir du récapitulatif déjà écrit dans Notion (netlify/lib/notif-devis.js), sans donnée nouvelle. Un devis n'écrit pas dans le journal SAISIES COMMERCIALES : sa ligne DEVIS fait foi. Le résultat est renvoyé à l'écran dans `notifCodir`.

Le test tests/devis-identique.test.mjs vérifie, à chaque passage, que la ligne Notion, le PDF et l'e-mail à l'émettrice sont identiques à ceux de la production (branche main), et que la seule différence est l'e-mail CODIR.

## Intégration

```js
import { envoieNotification, proprietesJournal } from "../lib/notifications.js";
// ... après l'écriture du journal :
const notif = await envoieNotification(saisie);
await notion.pages.update({ page_id: idLigneJournal, properties: proprietesJournal(notif) });
```

Colonnes du journal SAISIES COMMERCIALES (créées le 29/12/2026) : « Notification CODIR envoyée » (case) et « Motif notification » (texte, vide si tout va bien). Une vue filtrée « case décochée » montre les e-mails qui ne sont pas partis.

Le format `saisie` est documenté en tête de `netlify/lib/notifications.js` (typedef `Saisie`) ; un exemple par type est dans `tests/fixtures/notifications.mjs`.

## Avant la mise en ligne (côté Microsoft 365)

1. Autoriser l'application Azure du simulateur à envoyer **en tant que admin@chezjeannette.fr** : permission Graph `Mail.Send` (application) déjà accordée pour les devis ; si une *Application Access Policy* limite les boîtes autorisées, y ajouter admin@chezjeannette.fr.
2. Vérifier que admin@chezjeannette.fr est une boîte (ou boîte partagée) existante.
3. Dans Netlify, ajouter `NOTIF_EXPEDITEUR` et, si besoin, `NOTIF_DESTINATAIRES`.
4. Faire une saisie de test et vérifier la réception chez les trois destinataires (et l'arrivée hors courrier indésirable).

## Tests

`node --test tests/notifications.test.mjs` : construction de chaque type, échappement HTML, filtre des données personnelles, destinataires par défaut, envoi qui ne lève jamais d'erreur, appel Graph (expéditeur, destinataires, réponse, logo intégré).

## Destinataires réglés dans l'administration (29/12/2026)

L'administrateur choisit lui-même, dans `/admin.html` › « E-mails d'information », les destinataires des e-mails envoyés à chaque saisie. Ordre de priorité : liste de l'administration, sinon variable Netlify `NOTIF_DESTINATAIRES`, sinon liste par défaut.

L'alerte « nouvelle connexion » va uniquement aux administrateurs (variable `ADMINS`). Le pied des e-mails ne mentionne plus le CODIR : « envoyé aux personnes désignées par l'administrateur ».


## Devis : e-mails avec le PDF (30/12/2026)

- À la validation d'un devis, le PDF est envoyé par e-mail à la personne connectée (celle qui a validé), et aussi à la personne « Émis par » si c'est quelqu'un d'autre. Sans connexion Microsoft (mode mot de passe), seule la personne « Émis par » le reçoit, comme avant.
- L'e-mail d'information « Devis créé » porte le PDF du devis en pièce jointe (au-delà d'environ 3,5 Mo, le PDF n'est pas joint ; il reste dans Notion).
- Aucun de ces envois ne bloque l'enregistrement ni le téléchargement du PDF.
