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

L'Application numérote OCC-(plus grand numéro + 1). Sur les 12 dernières occupations, le N° OCC suit l'ID auto avec un écart constant de 14 (OCC-0282 = ID 296). L'API ne donne pas accès aux automatisations : à vérifier à la main dans OCCUPATIONS (menu ⚡). Si une automatisation remplit déjà le N° OCC, il faut choisir qui numérote, pour éviter deux numéros concurrents.

## Changements Notion proposés, non faits (validation requise)

1. Relier la nouvelle base DEVIS à MAISONS dans les deux sens (colonne « Devis (application) » dans MAISONS), pour voir les nouveaux devis depuis la fiche de la maison.
2. Vues de la nouvelle base DEVIS pour l'équipe : « Mes devis », « Par maison », « À relancer » (Envoyé depuis plus de 15 jours).
3. Page COMMERCIAL : remplacer le lien OUTILS vers DEVIS / SIMULATIONS par la nouvelle base DEVIS, garder l'ancienne sous un titre « Archives ».
4. Guide : mention des anciens devis dans « Faire entrer quelqu'un » et « Ajouter un prospect chaud ».
5. Le jour de la bascule : verrouiller l'ancienne base (pas de suppression) et ajouter « Archive, ne plus utiliser » à sa description.
