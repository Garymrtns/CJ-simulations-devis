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

À confirmer : seuil de 3 ou 4 jours, déduction dès le 1er jour, 1er ou 12 août 2026, division par les jours réels ou par 30, règle des anciens contrats. En attendant, un ancien contrat demande une confirmation explicite.

## Exceptions

Colonne facultative « Règle absence » dans OCCUPATIONS (« Nouveau contrat » ou « Ancien contrat »). Vide : la date d'entrée décide. Remplie : elle l'emporte, y compris après un transfert de chambre. Les exceptions se notent dans Notion, jamais dans le code.

## Limites connues

- La date du contrat est déduite de la date d'entrée (un transfert de chambre garde la date d'origine).
- Une absence qui traverse un transfert de chambre est à saisir en deux fois ; l'écran le signale.

## Données

Le motif d'absence reste dans la base ABSENCES : ni journal, ni e-mail. L'accès à cette base est à limiter dans Notion.

## Mise en service

1. Créer ABSENCES et AJUSTEMENTS sur le modèle du bac à sable, reliées aux vraies bases OCCUPATIONS et SENIORS.
2. Ajouter la connexion Notion de L'Application à ces deux bases.
3. Ajouter « Règle absence » à OCCUPATIONS et noter les exceptions.
4. Définir `NOTION_DS_ABSENCES`, `NOTION_DS_AJUSTEMENTS` et `REMISES_DEBUT` (premier mois d'absence suivi, AAAA-MM).
5. Ouvrir les modules aux personnes concernées dans Administration.

Tests : `npm test`, puis `tests/absence-bac-a-sable.mjs` contre les bases de test.
