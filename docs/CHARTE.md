# Charte graphique dans L'Application

Source : Charte graphique Chez Jeannette 2026. Couleurs définies une seule fois, en variables CSS en tête de `index.html`.

| Variable | Couleur | Rôle |
|---|---|---|
| `--indigo` | #3C33C3 (Violet) | Action principale, choix actif, liens |
| `--indigo-dark` | #2B2E71 (Violet Foncé) | Survol du bouton principal |
| `--encre` | #2B2E71 | Textes et titres |
| `--texte2` | #46437F | Textes secondaires (Violet Moyen assombri, contraste 4,5:1) |
| `--sourdine` | #5B5799 | Libellés discrets |
| `--plan` | #EBEBFA (Violet Clair) | Fond de page |
| `--trait` | #DCDAF0 | Bordures de cartes |
| `--champ-trait` | #8F89C4 | Bordures de champs (contraste 3:1) |
| `--corail` | #FF8859 | Accent, jamais pour du texte sur fond clair (2,3:1) |
| `--alerte` | #A8361A | Erreurs, distinct du corail |

Typographies : Poppins pour l'interface, Dancing Script pour la seule salutation (prénom), en Violet sur la barre blanche (le corail ne passe pas en contraste sur fond blanc).

Logos : `logo-cj.png` dans la barre (120 px, taille minimale écran de la charte), `logo-cj-baseline.png` sur l'écran d'accès (180 px). Icône d'application « Commercial CJ » : `icone-192.png`, `icone-512.png`, `apple-touch-icon.png`.

Exception volontaire : **l'aperçu du devis** (colonne de droite) garde ses couleurs et sa typographie d'origine, parce qu'il reflète le PDF remis aux familles, qui n'est pas modifié à la bascule. Le passage du PDF à la charte 2026 sera une évolution séparée, soumise à validation.

## Téléphone et thème (30/12/2026)

- Sous 720 px de large, la barre du haut n'affiche que le logo et un bouton « Menu » ; les liens (Accueil, Administration, Aide, Se déconnecter) s'ouvrent dans un panneau. Même comportement dans le module Devis.
- Thème clair imposé partout (`color-scheme: light`) : le module Devis avait hérité du thème sombre du simulateur, qui s'activait sur les téléphones réglés en mode sombre et rendait la page illisible avec la charte.
- Administration : le tableau défile horizontalement, la colonne des noms reste fixe.

## Temps de réponse (30/12/2026)

- Liste des chambres : requêtes Notion allégées (seules les colonnes utiles sont demandées) et copie partagée (Netlify Blobs) servie immédiatement puis rafraîchie en arrière-plan ; effacée après chaque saisie. Mesuré : environ 3,9 s à froid avant, 0,3 à 0,5 s après.
- Recherche de séjours par nom : une seule requête Notion pour toutes les personnes trouvées (au lieu d'une par personne). Mesuré sur une recherche large (33 séjours) : 1,9 à 2,4 s ; recherche ciblée : 0,6 s.
- Le contrôle de disponibilité au moment d'enregistrer relit toujours Notion, sans cache.
