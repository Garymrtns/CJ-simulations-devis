# Mise en ligne de L'Application

Choix du 29/12/2026 : L'Application est une **version de branche** du site actuel `cj-simulations-devis` (offre Netlify gratuite : une version de branche ne consomme pas de crédits, alors qu'un nouveau site coûterait 15 crédits par mise à jour, et à zéro crédit tous les sites de l'équipe s'arrêtent). Le site des commerciales (branche main) n'est pas touché. À la bascule, la branche application est fusionnée dans main : l'adresse actuelle devient L'Application, sans rien changer pour l'équipe.

Les secrets (secret client Microsoft, jeton Notion, SESSION_SECRET) sont saisis par Gary lui-même, directement dans Netlify. Ils ne passent jamais par une conversation.

## 1. Netlify : version de branche (fait le 29/12/2026)

Site cj-simulations-devis › Project configuration › Build & deploy › Branches and deploy contexts › Branch deploys : « Let me add individual branches » = `application`.
Adresse : `https://application--cj-simulations-devis.netlify.app`. Chaque envoi sur la branche application la met à jour (gratuit).

## 2. Microsoft 365 : inscription « L'Application - connexion » (administrateur Entra)

Fait le 29/12/2026 : ID d'application (client) `3379649d-9034-41ee-b23a-2106c56859d9`, annuaire `2a413b2d-ed3a-4244-83db-f7662d0ba9ec`, deux URI de redirection Web (version de branche et adresse après bascule). Reste : le secret client, créé par Gary.

1. entra.microsoft.com › Identité › Applications › Inscriptions d'applications › Nouvelle inscription.
2. Nom : `L'Application - connexion`. Types de comptes : **comptes de cet annuaire d'organisation uniquement**.
3. URI de redirection : plateforme **Web**, `https://application--cj-simulations-devis.netlify.app/api/auth/retour`. Ajouter aussi `https://cj-simulations-devis.netlify.app/api/auth/retour` (adresse après la bascule).
4. Créer. Noter l'**ID d'application (client)** et l'**ID de l'annuaire (locataire)**.
5. Certificats et secrets › Nouveau secret client (24 mois). Copier la **valeur** tout de suite : elle n'est plus affichée ensuite.
6. Autorisations d'API : laisser `User.Read` (délégué), rien d'autre.

Ne pas réutiliser l'inscription qui envoie les e-mails (M365_CLIENT_ID) : elle a des droits d'application (Mail.Send) qu'il vaut mieux tenir séparés de la connexion des personnes.

## 3. Notion : accès aux bases

Choix de Gary le 29/12/2026 : pas de connexion dédiée pour l'instant. La connexion existante « DEVIS/SIMULATION » (jeton NOTION_TOKEN, partagé avec le simulateur actuel) a été ouverte aux 8 bases : SENIORS, OCCUPATIONS, CHAMBRES, MAISONS PARTAGEES, PROSPECTS CHAUDS, SAISIES COMMERCIALES, DEVIS, DEVIS / SIMULATIONS. Conséquence assumée : ce jeton peut écrire dans toutes ces bases. Une connexion dédiée reste possible plus tard (procédure ci-dessous).

Si une base manque, L'Application affiche « L'Application n'a pas accès à la base Notion « … » ».

### Connexion dédiée « L'Application CJ » (optionnelle)

1. notion.so/profile/integrations › Nouvelle intégration › Interne, espace Chez Jeannette, nom `L'Application CJ`.
2. Capacités : lire, mettre à jour et insérer du contenu ; informations utilisateurs **avec adresses e-mail** (pour « Émis par »).
3. Copier le jeton (il sera collé dans NOTION_APP_TOKEN).
4. Onglet Accès : ajouter SENIORS, OCCUPATIONS, CHAMBRES, MAISONS PARTAGEES, PROSPECTS CHAUDS, SAISIES COMMERCIALES, DEVIS (nouvelle base) et DEVIS / SIMULATIONS (lecture des anciens devis).

Sans cette connexion, l'application utilise NOTION_TOKEN (celle du simulateur actuel), qui doit alors avoir accès aux mêmes bases, y compris DEVIS, PROSPECTS CHAUDS et SAISIES COMMERCIALES.

## 4. Netlify : variables de la version de branche

Les variables du site actuel (NOTION_TOKEN, M365_*, MOT_DE_PASSE…) s'appliquent déjà à la version de branche : rien à recopier.
Les nouvelles variables se créent avec une valeur **pour la branche `application` uniquement**, pour ne rien changer au site des commerciales : Project configuration › Environment variables › Add a variable › « Different value for each deploy context » › laisser Production vide › Branch : `application` = la valeur. Cocher « Contains secret values » pour les secrets.

| Variable | Valeur (branche application) | Secret |
|---|---|---|
| AUTH_CLIENT_ID | ID d'application de l'étape 2 | non |
| AUTH_CLIENT_SECRET | valeur du secret de l'étape 2 | oui |
| SESSION_SECRET | 64 caractères aléatoires (ex. Terminal : `openssl rand -hex 32`) | oui |
| ADMINS | adresse de l'administrateur (plusieurs : séparées par des virgules) | non |
| NOTIF_EXPEDITEUR | `admin@chezjeannette.fr` | non |
| NOTION_APP_TOKEN | jeton de l'étape 3 | oui |

M365_TENANT_ID (déjà présente) sert aussi à la connexion : même locataire. Elle peut être écrite en nom de domaine ; AUTH_TENANT_ID (branche, non secret) donne alors l'identifiant de l'annuaire `2a413b2d-ed3a-4244-83db-f7662d0ba9ec`, contrôlé à chaque connexion (ajoutée le 29/12/2026).
Facultatives : MODULES_STABLES (modules sans badge « EN TEST », défaut `devis`), NOTIF_ACTIVE (`non` coupe les e-mails d'information), AUTH_DOMAINE (défaut `chezjeannette.fr`), OCC_DECALAGE (défaut 14).

Après tout changement de variable : Deploys › sélectionner le dernier déploiement de la branche application › Retry deploy (gratuit pour une version de branche). Ne pas utiliser « Trigger deploy » sur la production : 15 crédits.

Tant que AUTH_CLIENT_ID, AUTH_CLIENT_SECRET ou SESSION_SECRET manque, la version de branche fonctionne en mode mot de passe d'équipe avec le seul module Devis.

## 5. Vérifications après déploiement

1. Ouvrir le site, « Se connecter avec Microsoft » : l'accueil affiche « Bonjour Prénom ! », tous les modules et la tuile Administration.
2. E-mail « Nouvelle connexion » reçu par l'administrateur (première connexion sur cet appareil).
3. Administration : la liste « E-mails d'information » et le tableau des personnes s'affichent.
4. Un vrai devis : ligne dans la nouvelle base DEVIS avec le PDF, e-mail habituel à l'émettrice, e-mail « Devis créé » aux destinataires d'information.

## 6. Ouvrir des modules

Tout se fait dans la page Administration du site : préparer l'accès d'une personne, cocher ses modules. Le module Devis est coché par défaut ; les administrateurs (ADMINS) ont tout. Le serveur vérifie ces droits à chaque appel ; l'écran ne fait que masquer.
