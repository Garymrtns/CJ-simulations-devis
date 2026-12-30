// Exemples FICTIFS de notifications CODIR, un par type de saisie.
// Servent aux tests et à la page d'aperçu (scripts/apercu-notifications.mjs).
// Noms, chambres et montants viennent de la maquette (données fictives).

const N = (id) => `https://www.notion.so/exemple-${id}`;
const marion = { nom: "Marion Auclair", email: "marion@chezjeannette.fr" };
const josephine = { nom: "Joséphine Cordellier", email: "josephine@chezjeannette.fr" };

/** @type {import("../../netlify/lib/notifications.js").Saisie[]} */
export const EXEMPLES = [
  {
    type: "devis_cree",
    titre: "Devis pour BASILE Jeanne, Rueil-Malmaison, chambre 2",
    objet: ["BASILE Jeanne", "Rueil-Malmaison, ch. 2", "3 618 €/mois"],
    auteur: josephine, quand: "2027-01-04T09:12:00+01:00", numeroSaisie: "S-0101",
    lignes: [
      { champ: "Numéro", valeur: "DEV-20270104-45EF" },
      { champ: "Maison et chambre", valeur: "Rueil-Malmaison, chambre 2 (RUEIL-02)" },
      { champ: "Configuration", valeur: "Une personne" },
      { champ: "Type de séjour", valeur: "Permanent" },
      { champ: "Niveau d’accompagnement", valeur: "AIDE 1" },
      { champ: "Total brut", valeur: "4 180 € / mois" },
      { champ: "Reste à charge", valeur: "3 618 € / mois" },
      { champ: "Frais de coordination", valeur: "890 €" },
    ],
    aSavoir: ["Le PDF a été envoyé à Joséphine Cordellier, comme d’habitude (envoi du devis inchangé)."],
    liens: [{ libelle: "Ligne DEVIS / SIMULATIONS", url: N("devis") }],
  },
  {
    type: "prospect_cree",
    titre: "DUPONT Marie et DUPONT Henri, positionnés sur Choisy-le-Roi, chambre 3",
    objet: ["DUPONT Marie et Henri", "Choisy-le-Roi, ch. 3"],
    auteur: josephine, quand: "2027-01-04T10:05:00+01:00", numeroSaisie: "S-0102",
    lignes: [
      { champ: "Personnes", valeur: "Couple, deux fiches créées" },
      { champ: "Chambre visée", valeur: "Choisy-le-Roi, chambre 3 (CHOIS-03)" },
      { champ: "Confiance", valeur: "Fort" },
      { champ: "Type de séjour", valeur: "Permanent" },
      { champ: "Arrivée", valeur: "Dans un mois, au plus tard le 04/02/2027" },
      { champ: "Devis repris", valeur: "DEV-20261218-1A2B" },
    ],
    liens: [{ libelle: "Fiche DUPONT Marie", url: N("prospect-1") }, { libelle: "Fiche DUPONT Henri", url: N("prospect-2") }],
  },
  {
    type: "prospect_modifie",
    titre: "LEROY Monique : prospect chaud mis à jour",
    objet: ["LEROY Monique", "Choisy-le-Roi, ch. 3"],
    auteur: marion, quand: "2027-01-05T16:40:00+01:00", numeroSaisie: "S-0103",
    lignes: [
      { champ: "Confiance", avant: "Fort", apres: "Très fort" },
      { champ: "Chambres visées", avant: "CHOIS-03", apres: "CHOIS-03 et CHATO-03" },
      { champ: "Arrivée", avant: "Dans 2 mois, au plus tard le 05/03/2027", apres: "Date précise : 15/02/2027" },
      { champ: "Type de séjour", avant: "Permanent", apres: "Permanent" },
    ],
    liens: [{ libelle: "Fiche prospect", url: N("prospect-3") }],
  },
  {
    type: "arrivee_creee",
    titre: "MARTIN Jeanne entre à Choisy-le-Roi, chambre 1, le 11/01/2027",
    objet: ["MARTIN Jeanne", "Choisy-le-Roi, ch. 1", "11/01/2027"],
    auteur: marion, quand: "2027-01-06T10:42:00+01:00", numeroSaisie: "S-0104",
    lignes: [
      { champ: "Maison et chambre", valeur: "Choisy-le-Roi, chambre 1 (CHOIS-01)" },
      { champ: "Date d’entrée", valeur: "11/01/2027" },
      { champ: "Type de séjour", valeur: "Permanent" },
      { champ: "Niveau d’accompagnement", valeur: "AIDE 1" },
      { champ: "Origine", valeur: "Prospect chaud, passé en « Converti »" },
      { champ: "Devis", valeur: "DEV-20261220-7C3D, relié à l’occupation" },
    ],
    aSavoir: ["Date de naissance pas encore renseignée : à compléter dans la fiche senior."],
    liens: [{ libelle: "Fiche senior", url: N("senior-1") }, { libelle: "Occupation OCC-0251", url: N("occ-1") }, { libelle: "Journal", url: N("journal-1") }],
  },
  {
    type: "arrivee_modifiee",
    titre: "BLANC Suzanne : arrivée prévue décalée d’une semaine",
    objet: ["BLANC Suzanne", "Rueil-Malmaison, ch. 2", "nouvelle entrée 21/01/2027"],
    auteur: marion, quand: "2027-01-07T11:20:00+01:00", numeroSaisie: "S-0105",
    lignes: [
      { champ: "Maison et chambre", avant: "Rueil-Malmaison, chambre 2", apres: "Rueil-Malmaison, chambre 2" },
      { champ: "Date d’entrée", avant: "14/01/2027", apres: "21/01/2027" },
      { champ: "Date de fin", avant: "28/01/2027", apres: "04/02/2027" },
      { champ: "Type de séjour", avant: "Immersion (TEST CJ)", apres: "Immersion (TEST CJ)" },
    ],
    aSavoir: ["Chambre libre sur toute la nouvelle période (vérifié avant l’enregistrement)."],
    liens: [{ libelle: "Occupation OCC-0262", url: N("occ-2") }],
  },
  {
    type: "transfert",
    titre: "LAMBERT Jeanne et Pierre changent de chambre à Rueil-Malmaison le 18/01/2027",
    objet: ["LAMBERT Jeanne et Pierre", "RUEIL-01 → RUEIL-05", "18/01/2027"],
    auteur: josephine, quand: "2027-01-08T09:30:00+01:00", numeroSaisie: "S-0106",
    lignes: [
      { champ: "Chambre", avant: "Rueil-Malmaison, chambre 1 (RUEIL-01)", apres: "Rueil-Malmaison, chambre 5 (RUEIL-05)" },
      { champ: "Date du transfert", avant: "—", apres: "18/01/2027" },
      { champ: "Personnes concernées", avant: "—", apres: "Le couple (conjoint inclus)" },
    ],
    aSavoir: ["Les deux occupations en RUEIL-01 sont closes au 18/01/2027 (motif « Transfert chambre ») et deux nouvelles sont créées en RUEIL-05."],
    liens: [{ libelle: "Occupations créées", url: N("occ-3") }, { libelle: "Journal", url: N("journal-2") }],
  },
  {
    type: "sejour_modifie",
    titre: "PETIT Yvonne passe en séjour permanent à Chatou, chambre 1",
    objet: ["PETIT Yvonne", "Chatou, ch. 1", "permanent"],
    auteur: marion, quand: "2027-01-08T15:05:00+01:00", numeroSaisie: "S-0107",
    lignes: [
      { champ: "Type de séjour", avant: "Temporaire convertible (TEMPO. CONVERTIBLE)", apres: "Permanent" },
      { champ: "Date de fin", avant: "15/01/2027", apres: "Aucune" },
    ],
    aSavoir: ["Pas d’interruption : même occupation, date de fin retirée."],
    liens: [{ libelle: "Occupation OCC-0238", url: N("occ-4") }],
  },
  {
    type: "depart",
    titre: "DURAND Marcel quitte Choisy-le-Roi, chambre 1, le 31/01/2027",
    objet: ["DURAND Marcel", "Choisy-le-Roi, ch. 1", "31/01/2027"],
    auteur: josephine, quand: "2027-01-09T10:15:00+01:00", numeroSaisie: "S-0108",
    lignes: [
      { champ: "Date de sortie", valeur: "31/01/2027 (fin de préavis et départ contractuel confirmés)" },
      { champ: "Motif", valeur: "EHPAD" },
      { champ: "Raisons détaillées", valeur: "Voir la fiche dans Notion" },
      { champ: "Conjoint", valeur: "Non concerné" },
    ],
    aSavoir: ["La chambre CHOIS-01 apparaîtra libre à partir du 31/01/2027."],
    liens: [{ libelle: "Occupation OCC-0101", url: N("occ-5") }],
  },
  {
    type: "annulation",
    titre: "Arrivée de ROUX Paul et Lucienne à Choisy-le-Roi annulée",
    objet: ["ROUX Paul et Lucienne", "Choisy-le-Roi, T2", "prévue le 05/02/2027"],
    auteur: marion, quand: "2027-01-10T17:50:00+01:00", numeroSaisie: "S-0109",
    lignes: [
      { champ: "Arrivée prévue", valeur: "05/02/2027, Choisy-le-Roi, T2 (CHOIS-T2)" },
      { champ: "Statut des occupations", valeur: "Annulée (conservées dans Notion)" },
      { champ: "Devenir du prospect", valeur: "À recycler" },
      { champ: "Raison", valeur: "Voir le journal dans Notion" },
    ],
    aSavoir: ["La chambre CHOIS-T2 redevient disponible à partir du 05/02/2027."],
    liens: [{ libelle: "Journal", url: N("journal-3") }],
  },
  {
    type: "saisie_incomplete",
    titre: "Nouvelle arrivée de GARNIER Odette : enregistrement interrompu",
    objet: ["GARNIER Odette", "Rueil-Malmaison, ch. 3", "à vérifier"],
    auteur: marion, quand: "2027-01-11T09:02:00+01:00", numeroSaisie: "S-0110",
    lignes: [
      { champ: "Fiche senior", valeur: "Créée" },
      { champ: "Occupation", valeur: "Créée (OCC-0255)" },
      { champ: "Prospect chaud", valeur: "Non mis à jour (Notion indisponible)" },
    ],
    aSavoir: [
      "Notion a cessé de répondre pendant l’enregistrement. La fiche et l’occupation sont bien créées.",
      "À faire : passer le prospect GARNIER Odette en « Converti » dans Notion, ou relancer la saisie depuis l’application.",
    ],
    liens: [{ libelle: "Occupation OCC-0255", url: N("occ-6") }, { libelle: "Fiche prospect", url: N("prospect-4") }],
  },
  {
    type: "connexion",
    titre: "Camille Dupont se connecte pour la première fois",
    objet: ["Camille Dupont", "première connexion"],
    auteur: { nom: "Camille Dupont", email: "camille.dupont@exemple.fr" }, quand: "2027-01-12T08:47:00+01:00",
    lignes: [{ champ: "Personne", valeur: "Camille Dupont (camille.dupont@exemple.fr)" }, { champ: "Appareil", valeur: "iPhone, Safari" }, { champ: "Lieu approximatif", valeur: "Rueil-Malmaison, France" }],
    aSavoir: ["Accès de base : module Devis. Pour ouvrir d'autres modules, passez par l'administration de L'Application."],
    liens: [{ libelle: "Administration", url: "https://exemple.netlify.app/admin.html" }],
    pied: "Alerte de sécurité envoyée à l'administrateur de L'Application à chaque première connexion sur un appareil. « Répondre » écrit à la personne connectée.",
  },
];
