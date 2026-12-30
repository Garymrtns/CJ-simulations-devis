# Rubrique « Signaler / proposer » (30/12/2026)

- Lien dans le menu du haut, sur toutes les pages (y compris Devis), pour toute personne connectée.
- Formulaire : type (Erreur à corriger, Amélioration, Question), « Cela m'empêche de travailler » pour une erreur, partie concernée (présélectionnée d'après la page d'où l'on vient), message (10 à 4 000 caractères).
- Chaque retour reçoit un numéro RET-001, RET-002… et part par e-mail aux administrateurs (variable ADMINS), depuis l'adresse d'envoi (NOTIF_EXPEDITEUR). Objet : « [CJ] Retour sur L'Application · <type> · RET-xxx · <partie> · <nom> ». « Répondre » écrit à la personne.
- Historique : Netlify Blobs, magasin « retours-application » (rien dans Notion). Chacun voit ses propres retours et leur statut ; l'administrateur voit tous les retours, filtre par statut et type, change le statut (Nouveau, En cours, Fait, Écarté) et peut écrire une réponse visible par la personne. Chaque changement est horodaté dans la fiche.
- Si l'e-mail ne part pas, le retour reste enregistré et la page l'indique (l'administrateur voit le motif).
