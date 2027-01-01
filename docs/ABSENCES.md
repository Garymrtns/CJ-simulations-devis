# Absences et remises du mois

Deux modules, fermés tant que `NOTION_DS_ABSENCES` et `NOTION_DS_AJUSTEMENTS` ne sont pas définies :

- **Absence d'un colocataire** : départ, motif, retour (ou « encore inconnu »). Le retour se complète sur la même absence.
- **Remises du mois** : lignes calculées, validation, report dans XIMI (manuel), jours de présence du mois précédent.

## Calcul

Tout est dans `app/remises.js` (réglages en tête de fichier, dans `REGLES`). Remise du mois = ce qui est dû à date, moins ce qui figure déjà sur les lignes validées, mois d'absence par mois d'absence.

- Ni le jour de départ ni le jour de retour ne comptent.
- Retour connu : les jours sont déduits jusqu'à la fin du mois facturé. Retour inconnu : jusqu'à la fin du mois précédent.
- Une ligne « Validé » ou « Saisi dans XIMI » ne bouge plus. Si l'absence change ensuite, l'écart passe sur une prochaine facture.
- Un mois déjà réglé garde son forfait, même si le contrat change.
- Corrections automatiques sur 6 mois au plus.

À confirmer : seuil de 3 ou 4 jours, déduction dès le 1er jour, division par les jours réels ou par 30, formule des anciennes règles.

## Anciennes ou nouvelles règles

Case « Anciennes règles absence » dans SENIORS. Vide : nouvelles règles. Cochée : anciennes règles. La date d'entrée ne compte plus, et un transfert de chambre ne change rien.

Anciennes règles : courses et 30 % des services dès le 1er jour plein, pour tous les motifs. C'est la formule du classeur de suivi 2026, à faire confirmer par Alexandre.

Un mois déjà validé garde ses règles : cocher ou décocher la case ne reprend rien. Sans cette case dans SENIORS, le calcul s'arrête.

## Limites connues

- Le forfait utilisé est celui inscrit dans OCCUPATIONS au moment du calcul. Après une hausse de tarif, une absence du mois d'avant serait calculée au nouveau prix : il faudra un historique des forfaits.
- Une absence qui traverse un transfert de chambre est à saisir en deux fois ; l'écran le signale.

## Données

Le motif d'absence reste dans la base ABSENCES : ni journal, ni e-mail. L'accès à cette base est à limiter dans Notion.

## Mise en service

1. Créer ABSENCES et AJUSTEMENTS sur le modèle du bac à sable, reliées aux vraies bases OCCUPATIONS et SENIORS.
2. Ajouter la connexion Notion de L'Application à ces deux bases.
3. Ajouter la case « Anciennes règles absence » à SENIORS et la cocher pour les colocataires concernés, AVANT d'ouvrir le module.
4. Définir `NOTION_DS_ABSENCES`, `NOTION_DS_AJUSTEMENTS` et `REMISES_DEBUT` (premier mois d'absence suivi, AAAA-MM).
5. Ouvrir les modules aux personnes concernées dans Administration.

Tests : `npm test`, puis `tests/absence-bac-a-sable.mjs` contre les bases de test.
