// Devis FICTIF au format envoyé par l'écran (version 4). Sert à vérifier que la nouvelle
// application écrit exactement la même chose dans Notion que le simulateur en production.
export const DEVIS = {
  version: 4,
  titre: "BASILE Jeanne", numero: "DEV-20270104-45EF", emission: "2027-01-04", validite: "2027-02-03",
  destinataire: ["Madame Jeanne BASILE"], objet: "Simulation de reste à charge · Rueil-Malmaison, chambre 2", duree: null,
  entete: "Détail mensuel",
  lignes: [
    { libelle: "Loyer", montant: 1290, style: "", precision: "" },
    { libelle: "Forfait d'aide et d'accompagnement", montant: 1890, style: "", precision: "" },
    { libelle: "Charges et services", montant: 1000, style: "", precision: "" },
    { libelle: "Total brut", montant: 4180, style: "fond", precision: "" },
    { libelle: "Crédit d'impôt (*)", montant: -562.5, style: "abat", precision: "" },
    { libelle: "Reste à charge (**)", montant: 3617.5, style: "fond", precision: "" },
  ],
  parPersonne: null,
  entree: [{ libelle: "Frais de Coordination (à l'entrée)", valeur: "890,00 €" }, { libelle: "Dépôt de garantie", valeur: "1 290,00 €" }],
  offre: null, renvoi1: "(*) Crédit d'impôt de 50 % sur le forfait, dans la limite du plafond.", renvoi2: "(**) Hors aide au logement et APA.",
  creditInclus: true, verso: true,
  texteValidite: "Simulation valable pour une durée de 30 jours à compter de sa date d'émission, soit jusqu'au 03/02/2027.",
  pied: "Jeanne BASILE",
  commercialId: "user-josephine", niveau: 1,
  chambre: { ident: "RUEIL-02", label: "Chambre 2", selectNotion: "CHAMBRE 2", maison: "Rueil-Malmaison", maisonPage: "page-rueil" },
  recap: [["Maison", "Rueil-Malmaison"], ["Chambre", "Chambre 2 (RUEIL-02)"], ["Configuration", "Une personne"], ["Séjour", "Permanent"],
    ["Niveau d'aide", "AIDE 1"], ["Numéro", "DEV-20270104-45EF"], ["Total brut", "4 180 € /mois"], ["Reste à charge", "3 618 € /mois (exact 3 617,50 €)"],
    ["Frais de coordination", "890,00 €"], ["Dépôt de garantie", "1 290,00 €"], ["Émis par", "Joséphine Cordellier"]],
  forces: false, resume: "",
};
