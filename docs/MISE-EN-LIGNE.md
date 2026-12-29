# Mise en ligne de L'Application

## 1. Microsoft 365 : inscription « L'Application - connexion » (administrateur Entra)

1. Portail Entra (entra.microsoft.com) › Identité › Applications › Inscriptions d'applications › Nouvelle inscription.
2. Nom : `L'Application - connexion`. Types de comptes : **comptes de cet annuaire d'organisation uniquement** (locataire unique).
3. URI de redirection : plateforme **Web**, `https://<adresse-du-site>/api/auth/retour` (ajouter aussi l'adresse du site de test si différente).
4. Créer. Noter l'**ID d'application (client)**.
5. Certificats et secrets › Nouveau secret client (24 mois). Copier la **valeur** tout de suite (elle n'est plus affichée ensuite).
6. Autorisations d'API : laisser `User.Read` (délégué). Aucune autre permission n'est nécessaire : l'application ne lit que le nom et l'e-mail de la personne connectée.
7. Facultatif : Applications d'entreprise › L'Application - connexion › Propriétés › « Affectation requise » = Oui, puis affecter les personnes autorisées (sinon tout compte @chezjeannette.fr peut se connecter et obtient le module Devis).

Ne pas réutiliser l'inscription qui envoie les e-mails (M365_CLIENT_ID) : elle a des droits d'application (Mail.Send) qu'il vaut mieux tenir séparés de la connexion des personnes.

## 2. Notion : connexion « L'Application »

Console développeur Notion › Nouvelle intégration interne `L'Application CJ`, capacités : lire, mettre à jour, insérer ; informations utilisateurs avec e-mail. Partager avec l'intégration : SENIORS, OCCUPATIONS, CHAMBRES, MAISONS PARTAGÉES, PROSPECTS CHAUDS, SAISIES COMMERCIALES, DEVIS / SIMULATIONS. Sans cette connexion, l'application utilise NOTION_TOKEN (celle du simulateur).

## 3. Netlify : variables du site

| Variable | Valeur |
|---|---|
| NOTION_TOKEN, MOT_DE_PASSE, M365_TENANT_ID, M365_CLIENT_ID, M365_CLIENT_SECRET, M365_EXPEDITEUR | recopiées du site actuel |
| AUTH_CLIENT_ID | ID d'application de l'étape 1 |
| AUTH_CLIENT_SECRET | valeur du secret de l'étape 1 |
| SESSION_SECRET | longue valeur aléatoire (64 caractères), propre à ce site |
| ACCES_TESTEURS | `gary@chezjeannette.fr` (ajouter les autres testeurs, séparés par des virgules) |
| MODULES_TOUS | `devis` (ajouter un module quand il est ouvert à tous, ex. `devis,prospect`) |
| NOTION_APP_TOKEN | jeton de l'étape 2 (facultatif mais conseillé) |
| NOTIF_EXPEDITEUR | `admin@chezjeannette.fr` |

Tant que AUTH_CLIENT_ID, AUTH_CLIENT_SECRET ou SESSION_SECRET manque, le site fonctionne en mode mot de passe d'équipe avec le seul module Devis. Après tout changement de variable : Netlify › Deploys › Trigger deploy.

## 4. Ouvrir un module à quelqu'un

- Ajouter un testeur : ajouter son e-mail dans ACCES_TESTEURS.
- Ouvrir un module à toute l'équipe : ajouter son identifiant dans MODULES_TOUS (`prospect`, `arrivee`, `modifier-arrivee`, `transfert`, `sejour`, `depart`, `annulation`).
Le serveur vérifie ces droits à chaque enregistrement ; l'écran ne fait que masquer.
