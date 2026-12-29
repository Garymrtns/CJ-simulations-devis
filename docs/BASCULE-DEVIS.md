# Bascule de l'ancienne base DEVIS / SIMULATIONS

État relevé dans Notion le 29/12/2026.

## Ce qui dépend encore de l'ancienne base

| Où | Quoi | Effet à l'archivage |
|---|---|---|
| Simulateur en production (branche main) | écrit chaque devis dans DEVIS / SIMULATIONS | à couper le jour de la bascule (le site de production passe sur L'Application) |
| MAISONS PARTAGEES | relation « DEVIS », affichée dans le panneau de chaque maison | les anciens devis restent visibles ; les nouveaux n'y apparaissent pas (voir plus bas) |
| OCCUPATIONS | relation « Simulation (devis) » | aucune occupation n'y est reliée aujourd'hui ; L'Application l'utilise pour un ancien devis repris à l'arrivée |
| Page COMMERCIAL | lien vers la base dans l'encadré OUTILS | à remplacer par la nouvelle base DEVIS |
| Liens et mentions dans d'autres pages | aucun (rétroliens vides) | rien |

Contenu : 1 016 lignes créées en 2026 (396 Brouillon, 254 Envoyé, 45 Refusé, 26 Accepté, 2 Doublon, 293 sans statut).

## Ce que L'Application fait de l'ancienne base

- **Lecture seule.** La recherche de devis (modules Arrivée et Prospect) cherche d'abord dans la nouvelle base DEVIS, puis dans l'ancienne (10 résultats au plus, marqués « Ancien devis »). Variable `NOTION_DS_DEVIS_ANCIEN` : identifiant de la base, ou `aucune` pour la désactiver (bac à sable).
- **Arrivée depuis un ancien devis.** L'occupation est reliée par la colonne existante « Simulation (devis) ». Le statut de l'ancien devis n'est pas modifié.
- **Prospect depuis un ancien devis.** La fiche est pré-remplie ; le devis n'est pas relié (la colonne « Devis » de PROSPECTS pointe vers la nouvelle base).
- Si la lecture de l'ancienne base échoue, la recherche continue avec la nouvelle base seule.

## Numérotation des occupations

Relevé dans Notion le 29/12/2026 (menu Automatisations d'OCCUPATIONS) :
- automatisation active « Quand ajout de page → N° OCC = "OCC-" + format(ID auto − 14).padStart(4, "0") » ;
- une seconde automatisation, suspendue et non valide (« créer une page dans une autre base », sans base cible) : sans effet.
- SENIORS et DEVIS / SIMULATIONS : aucune automatisation.

L'application applique la même règle : elle crée l'occupation avec un numéro provisoire (plus grand + 1), lit l'ID auto renvoyé par Notion et écrit OCC-(ID − 14). L'automatisation écrit la même valeur, quel que soit l'ordre. Le numéro annoncé dans le journal et l'e-mail est donc celui que Notion affiche, même après une occupation supprimée (trou dans la suite, comme OCC-0273).
Variables : `OCC_DECALAGE` (14 par défaut), `OCC_NUMEROTATION=max` pour garder le numéro provisoire (bac à sable, tests).

## Changements Notion

Appliqués le 29/12/2026 (validés par Gary) :
- Base DEVIS : vues « Mes devis » (Émis par = moi), « Par maison » (groupée), « À relancer » (ni Accepté, ni Refusé, ni Expiré, ni Doublon ; les plus anciens en premier).
- Page COMMERCIAL : l'encadré OUTILS pointe vers la nouvelle base DEVIS ; DEVIS / SIMULATIONS est descendue dans la liste du bas, intacte.
- Guide : mention des anciens devis dans « Faire entrer quelqu'un » et « Ajouter un prospect chaud ».

Non retenu pour l'instant : relation DEVIS ↔ MAISONS à double sens.

Jour de la bascule : verrouiller l'ancienne base (pas de suppression) et ajouter « Archive, ne plus utiliser » à sa description.
