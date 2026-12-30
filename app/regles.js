// @ts-check
// Règles métier de L'Application, À UN SEUL ENDROIT : utilisées par l'écran (messages
// immédiats) et par le serveur (contrôle final avant écriture dans Notion).
// Aucune dépendance : fonctionne dans le navigateur et dans Node.

export const TYPES_SEJOUR = ["PERMANENT", "TEST CJ", "TEMPO. CONVERTIBLE", "TEMPO. FERME"];
export const NIVEAUX = ["AIDE 1", "AIDE 2", "AIDE 3"];
export const MOTIFS_DEPART = ["Retour à Domicile", "EHPAD", "RSS", "Hospitalisation", "Décès", "Autonomie --", "Temporaire"];
// Prospects chauds : deux niveaux seulement (décision de Gary, 30/12/2026).
export const CONFIANCE = ["Très fort", "Fort"];
export const CONFIANCE_AIDE = { "Très fort": "décision prise, organisation de l'arrivée en cours", Fort: "intérêt marqué, évaluation en cours" };

/** Durées types d'un court séjour (mêmes libellés que la base PROSPECTS CHAUDS). */
export const DUREES = [
  ["1 semaine (7 jours)", 7, 0], ["2 semaines (14 jours)", 14, 0], ["3 semaines (21 jours)", 21, 0],
  ["1 mois", 0, 1], ["2 mois", 0, 2], ["3 mois", 0, 3],
];
/** Délais d'arrivée annoncés (mêmes libellés que la base PROSPECTS CHAUDS). */
export const DELAIS = [["Une semaine", 7, 0], ["2 semaines", 14, 0], ["3 semaines", 21, 0], ["Un mois", 0, 1], ["2 mois", 0, 2], ["Date précise", 0, 0]];
/** Prolongations proposées. */
export const PROLONGATIONS = [["+1 semaine", 7, 0], ["+2 semaines", 14, 0], ["+1 mois", 0, 1], ["+2 mois", 0, 2], ["+3 mois", 0, 3]];

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const estDate = (v) => typeof v === "string" && ISO.test(v) && !Number.isNaN(Date.parse(v + "T12:00:00Z"));
/** Décale une date ISO de n jours et/ou n mois. Un mois s'arrête au dernier jour du mois visé (31/03 + 1 mois = 30/04). */
export function decale(iso, jours = 0, mois = 0) {
  const d = new Date(iso + "T12:00:00Z");
  if (mois) {
    const jour = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + mois);
    const dernier = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(jour, dernier));
  }
  if (jours) d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}
const trouve = (table, libelle) => table.find(([l]) => l === libelle);
/** Fin d'un court séjour à partir de l'entrée et de la durée type. */
export function finSejour(entree, duree) { const t = trouve(DUREES, duree); return t && estDate(entree) ? decale(entree, t[1], t[2]) : null; }
/** Arrivée au plus tard à partir d'aujourd'hui et du délai annoncé. */
export function arriveeAuPlusTard(aujourdhui, delai) { const t = trouve(DELAIS, delai); return t && t[0] !== "Date précise" ? decale(aujourdhui, t[1], t[2]) : null; }
export function prolonge(fin, choix) { const t = trouve(PROLONGATIONS, choix); return t && estDate(fin) ? decale(fin, t[1], t[2]) : null; }
export const estCourt = (type) => Boolean(type) && type !== "PERMANENT";

/**
 * Deux périodes se chevauchent-elles ? Sortie absente = séjour ouvert (permanent).
 * Sortie et entrée le même jour sont autorisées (même règle que la formule « Conflit planning »).
 * @param {{entree: string, sortie?: string|null}} a
 * @param {{entree: string, sortie?: string|null}} b
 */
export function chevauche(a, b) {
  const finA = a.sortie || "9999-12-31", finB = b.sortie || "9999-12-31";
  return a.entree < finB && b.entree < finA;
}

/**
 * Disponibilité d'une chambre sur une période.
 * @param {Array<{id: string, entree: string, sortie?: string|null, nom?: string, couple?: boolean, annulee?: boolean}>} occupations de la chambre
 * @param {{entree: string, sortie?: string|null}} periode
 * @param {{exclure?: string[], couple?: boolean}} [options] exclure : occupations ignorées (celle qu'on modifie) ; couple : le conjoint arrive dans la même chambre
 * @returns {{libre: boolean, conflits: Array<any>}}
 */
export function disponibilite(occupations, periode, options = {}) {
  const exclure = new Set(options.exclure || []);
  const conflits = occupations.filter((o) => !o.annulee && !exclure.has(o.id) && chevauche(o, periode));
  return { libre: conflits.length === 0, conflits };
}

/** Phrase lisible sur la disponibilité d'une chambre aujourd'hui et ensuite. */
export function resumeDispo(occupations, aujourdhui) {
  const actives = occupations.filter((o) => !o.annulee && (!o.sortie || o.sortie > aujourdhui)).sort((x, y) => x.entree.localeCompare(y.entree));
  const enCours = actives.find((o) => o.entree <= aujourdhui);
  const prochaine = actives.find((o) => o.entree > aujourdhui);
  const fr = (d) => d.split("-").reverse().join("/");
  if (!enCours && !prochaine) return "libre";
  if (!enCours) return "libre jusqu'au " + fr(prochaine.entree) + " (arrivée prévue)";
  if (!enCours.sortie) return "occupée";
  return "libre à partir du " + fr(enCours.sortie) + (prochaine ? ", réservée à partir du " + fr(prochaine.entree) : "");
}

/** Une occupation est annulée quand sa sortie égale son entrée et que ses raisons le disent. */
export const estAnnulee = (o) => Boolean(o.sortie) && o.sortie === o.entree && /annul/i.test(o.raisons || "");

/** Nom de fiche au format Notion « NOM Prénom ». */
export function nomFiche(nom, prenom) {
  const N = String(nom || "").trim().toUpperCase();
  const P = String(prenom || "").trim().toLowerCase().replace(/(^|[\s\-'])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase());
  return [N, P].filter(Boolean).join(" ");
}

/** Erreurs de saisie communes. Renvoie une liste de messages (vide si tout va bien). */
export function controlePersonne(p, { dateNaissanceObligatoire = false } = {}) {
  const e = [];
  if (!p || (!p.seniorId && !String(p.nom || "").trim())) e.push("Le nom est obligatoire.");
  if (p && !p.seniorId && !String(p.prenom || "").trim()) e.push("Le prénom est obligatoire.");
  if (p && p.niveau && !NIVEAUX.includes(p.niveau)) e.push("Niveau d'accompagnement inconnu.");
  if (p && p.naissance && !estDate(p.naissance)) e.push("Date de naissance invalide.");
  if (dateNaissanceObligatoire && p && !p.seniorId && !p.naissance) e.push("La date de naissance est obligatoire.");
  return e;
}

export function controleSejour(s) {
  const e = [];
  if (!TYPES_SEJOUR.includes(s.type)) e.push("Type de séjour à choisir.");
  if (!estDate(s.entree)) e.push("Date d'entrée invalide.");
  if (estCourt(s.type)) {
    if (!estDate(s.fin)) e.push("Un court séjour doit avoir une date de fin.");
    else if (estDate(s.entree) && s.fin <= s.entree) e.push("La date de fin doit être après la date d'entrée.");
  }
  return e;
}
