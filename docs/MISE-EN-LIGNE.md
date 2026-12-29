# Mise en ligne de L'Application (site de test)

Ordre à suivre : Netlify d'abord (pour connaître l'adresse du site), puis Microsoft 365, puis Notion, puis les variables. Le site actuel des commerciales (branche main) n'est pas touché.

Les secrets (secret client Microsoft, jeton Notion, SESSION_SECRET) sont saisis par Gary lui-même, directement dans Netlify. Ils ne passent jamais par une conversation.

## 1. Netlify : second site sur la branche « application »

1. app.netlify.com › Add new project › Import an existing project › GitHub › dépôt `CJ-simulations-devis`.
2. Branch to deploy : `application`. Build command : vide. Publish directory : `.` (lu dans netlify.toml). Functions : `netlify/functions` (idem).
3. Deploy. Puis Project configuration › Change project name : par exemple `cj-application-test`. Adresse obtenue : `https://cj-application-test.netlify.app`.
4. Le premier déploiement tourne sans variables : la page de connexion s'affiche avec un message d'erreur, c'est normal.

## 2. Microsoft 365 : inscription « L'Application - connexion » (administrateur Entra)

1. entra.microsoft.com › Identité › Applications › Inscriptions d'applications › Nouvelle inscription.
2. Nom : `L'Application - connexion`. Types de comptes : **comptes de cet annuaire d'organisation uniquement**.
3. URI de redirection : plateforme **Web**, `https://<adresse-du-site>/api/auth/retour` (adresse de l'étape 1).
4. Créer. Noter l'**ID d'application (client)** et l'**ID de l'annuaire (locataire)**.
5. Certificats et secrets › Nouveau secret client (24 mois). Copier la **valeur** tout de suite : elle n'est plus affichée ensuite.
6. Autorisations d'API : laisser `User.Read` (délégué), rien d'autre.

Ne pas réutiliser l'inscription qui envoie les e-mails (M365_CLIENT_ID) : elle a des droits d'application (Mail.Send) qu'il vaut mieux tenir séparés de la connexion des personnes.

## 3. Notion : connexion « L'Application CJ » (facultatif mais conseillé)

1. notion.so/profile/integrations › Nouvelle intégration › Interne, espace Chez Jeannette, nom `L'Application CJ`.
2. Capacités : lire, mettre à jour et insérer du contenu ; informations utilisateurs **avec adresses e-mail** (pour « Émis par »).
3. Copier le jeton (il sera collé dans NOTION_APP_TOKEN).
4. Onglet Accès : ajouter SENIORS, OCCUPATIONS, CHAMBRES, MAISONS PARTAGEES, PROSPECTS CHAUDS, SAISIES COMMERCIALES, DEVIS (nouvelle base) et DEVIS / SIMULATIONS (lecture des anciens devis).

Sans cette connexion, l'application utilise NOTION_TOKEN (celle du simulateur actuel), qui doit alors avoir accès aux mêmes bases, y compris DEVIS, PROSPECTS CHAUDS et SAISIES COMMERCIALES.

## 4. Netlify : variables du site de test

Project configuration › Environment variables › Add a variable (cocher « Contains secret values » pour les secrets).

| Variable | Valeur | Secret |
|---|---|---|
| NOTION_TOKEN, M365_CLIENT_ID, M365_CLIENT_SECRET, M365_EXPEDITEUR, MOT_DE_PASSE | recopiées du site actuel | oui pour les deux secrets et le mot de passe |
| M365_TENANT_ID | recopiée du site actuel (même locataire que l'étape 2) | non |
| AUTH_CLIENT_ID | ID d'application de l'étape 2 | non |
| AUTH_CLIENT_SECRET | valeur du secret de l'étape 2 | oui |
| SESSION_SECRET | 64 caractères aléatoires, propres à ce site (ex. Terminal : `openssl rand -hex 32`) | oui |
| ADMINS | adresse de l'administrateur (plusieurs : séparées par des virgules) | non |
| NOTIF_EXPEDITEUR | `admin@chezjeannette.fr` | non |
| NOTION_APP_TOKEN | jeton de l'étape 3 | oui |

Facultatives : MODULES_STABLES (modules affichés sans badge « EN TEST », défaut `devis`), NOTIF_ACTIVE (`non` coupe les e-mails d'information), AUTH_DOMAINE (défaut `chezjeannette.fr`), OCC_DECALAGE (défaut 14).

Après tout changement de variable : Deploys › Trigger deploy › Deploy project.

Tant que AUTH_CLIENT_ID, AUTH_CLIENT_SECRET ou SESSION_SECRET manque, le site fonctionne en mode mot de passe d'équipe avec le seul module Devis.

## 5. Vérifications après déploiement

1. Ouvrir le site, « Se connecter avec Microsoft » : l'accueil affiche « Bonjour Prénom ! », tous les modules et la tuile Administration.
2. E-mail « Nouvelle connexion » reçu par l'administrateur (première connexion sur cet appareil).
3. Administration : la liste « E-mails d'information » et le tableau des personnes s'affichent.
4. Un vrai devis : ligne dans la nouvelle base DEVIS avec le PDF, e-mail habituel à l'émettrice, e-mail « Devis créé » aux destinataires d'information.

## 6. Ouvrir des modules

Tout se fait dans la page Administration du site : préparer l'accès d'une personne, cocher ses modules. Le module Devis est coché par défaut ; les administrateurs (ADMINS) ont tout. Le serveur vérifie ces droits à chaque appel ; l'écran ne fait que masquer.
