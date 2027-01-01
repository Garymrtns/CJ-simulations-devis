// @ts-check
// Remises pour absence : LA règle de calcul, à un seul endroit (écran et serveur).
// Aucune dépendance réseau : fonctionne dans le navigateur et dans Node.
//
// Sources : e-mail « Absence des colocs & Facturation » du 12/08/2026, processus de facturation du
// 21/12/2026, réunion interne du 19/10/2026. Les points encore à trancher sont des réglages ci-dessous.
import { decale, estDate } from "./regles.js";

export const REGLES = {
  /** Courses : il faut PLUS de 3 jours pleins (donc 4). À confirmer : 3 ou 4. */
  seuilCourses: 3,
  /** Une fois le seuil passé, la déduction part du 1er jour plein. À confirmer. */
  coursesDesPremierJour: true,
  /** Services : remise à partir du 16e jour plein. */
  joursServicesSansRemise: 15,
  tauxServices: 0.3,
  motifsServices: ["Hospitalisation"],
  /** Contrats signés à partir de cette date : règle automatique. À confirmer : 1er ou 12 août. */
  nouveauxContrats: "2026-08-12",
  /** "reels" : on divise par le nombre de jours du mois ; un nombre (30) : toujours ce nombre. À confirmer. */
  baseJours: /** @type {"reels" | number} */ ("reels"),
};
export const MOTIFS_ABSENCE = ["Hospitalisation", "Week-end famille", "Vacances", "Autre"];
export const STATUTS_FIGES = ["Validé", "Saisi dans XIMI"];

export const moisDe = (/** @type {string} */ iso) => iso.slice(0, 7);
export const estMois = (/** @type {unknown} */ m) => typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export const decaleMois = (/** @type {string} */ mois, /** @type {number} */ n) => moisDe(decale(mois + "-01", 0, n));
export const finDeMois = (/** @type {string} */ mois) => decale(decaleMois(mois, 1) + "-01", -1);
export const joursDuMois = (/** @type {string} */ mois) => Number(finDeMois(mois).slice(8));
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const libelleMois = (/** @type {string} */ mois) => `${MOIS[Number(mois.slice(5)) - 1]} ${mois.slice(0, 4)}`;
const arrondi = (/** @type {number} */ x) => { const v = Math.round((x + Number.EPSILON * Math.sign(x)) * 100) / 100; return v === 0 ? 0 : v; };
const ecart = (/** @type {string} */ a, /** @type {string} */ b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);

/**
 * @typedef {{id?: string, depart: string, retour?: string|null, motif: string, annulee?: boolean}} Absence
 *   depart : jour du départ (présent) ; retour : jour du retour (présent). Aucun des deux ne compte.
 * @typedef {{entree: string, sortie?: string|null}} Periode
 * @typedef {Record<string, {c: number, s: number, fc?: number|null, fs?: number|null}>} Detail
 *   par mois d'absence : jours déduits courses (c) et services (s), forfaits appliqués (fc, fs)
 */

/** Jours pleins d'une absence, sans le départ ni le retour. null si le retour est inconnu. */
export const joursPleins = (/** @type {Absence} */ a) => (a.retour ? Math.max(0, ecart(a.depart, a.retour) - 1) : null);

/** Erreurs de saisie d'une absence. autres : absences déjà connues du même séjour. */
export function controleAbsence(/** @type {any} */ a, /** @type {Periode|null} */ occ = null, /** @type {any[]} */ autres = []) {
  const e = [];
  if (!MOTIFS_ABSENCE.includes(a.motif)) e.push("Motif à choisir.");
  if (!estDate(a.depart)) { e.push("Jour du départ à saisir."); return e; }
  if (a.retour && !estDate(a.retour)) e.push("Jour de retour invalide.");
  else if (a.retour && a.retour <= a.depart) e.push("Le retour doit être après le départ.");
  if (occ && a.depart < occ.entree) e.push("Le départ est avant l'entrée du colocataire dans la maison.");
  if (occ && occ.sortie && a.depart >= occ.sortie) e.push("Le départ est après la sortie définitive du colocataire.");
  const fin = a.retour || "9999-12-31";
  if (autres.some((x) => !x.annulee && x.id !== a.id && x.depart < fin && a.depart < (x.retour || "9999-12-31"))) e.push("Une autre absence est déjà enregistrée sur ces dates. Modifiez-la au lieu d'en créer une nouvelle.");
  return e;
}

/** Dernier jour pris en compte sur la facture du mois : fin du mois facturé si le retour est connu, fin du mois précédent sinon. */
export const horizon = (/** @type {Absence} */ a, /** @type {string} */ moisFacture) => (a.retour ? finDeMois(moisFacture) : decale(moisFacture + "-01", -1));

/** Jours à déduire au total pour une absence, vus depuis la facture d'un mois. @returns {Detail} */
export function joursDus(/** @type {Absence} */ a, /** @type {Periode} */ occ, /** @type {string} */ moisFacture, regles = REGLES, depuis = "0000-00") {
  /** @type {Detail} */
  const d = {};
  if (a.annulee) return d;
  let fin = horizon(a, moisFacture);
  if (a.retour && decale(a.retour, -1) < fin) fin = decale(a.retour, -1);
  // Après la sortie définitive, le séjour n'est plus facturé : rien à déduire.
  if (occ.sortie && decale(occ.sortie, -1) < fin) fin = decale(occ.sortie, -1);
  const connus = Math.max(0, ecart(a.depart, fin));
  const total = a.retour && !(occ.sortie && occ.sortie < a.retour) ? joursPleins(a) || 0 : connus;
  const courses = total > regles.seuilCourses, services = regles.motifsServices.includes(a.motif);
  for (let rang = 1; rang <= connus; rang++) {
    const m = moisDe(decale(a.depart, rang));
    const c = courses && (regles.coursesDesPremierJour || rang > regles.seuilCourses) ? 1 : 0;
    const s = services && rang > regles.joursServicesSansRemise ? 1 : 0;
    if (m < depuis || (!c && !s)) continue;
    d[m] = d[m] || { c: 0, s: 0 };
    d[m].c += c; d[m].s += s;
  }
  return d;
}

/** Additionne des détails (le premier forfait connu d'un mois est gardé). @returns {Detail} */
export function cumule(/** @type {Detail[]} */ details, depuis = "0000-00") {
  /** @type {Detail} */
  const r = {};
  for (const d of details) for (const [m, x] of Object.entries(d || {})) {
    if (m < depuis) continue;
    const y = (r[m] = r[m] || { c: 0, s: 0 });
    y.c += x.c || 0; y.s += x.s || 0;
    if (y.fc == null && x.fc != null) y.fc = x.fc;
    if (y.fs == null && x.fs != null) y.fs = x.fs;
  }
  return r;
}

/**
 * Remise à porter sur la facture d'un mois = ce qui est dû à date, moins ce qui a déjà été accordé.
 * @param {{absences: Absence[], occ: Periode, mois: string, accorde?: Detail[], forfaits: {courses: number|null, services: number|null}, regles?: typeof REGLES, depuis?: string}} p
 */
export function calculeRemise({ absences, occ, mois, accorde = [], forfaits, regles = REGLES, depuis = "0000-00" }) {
  const du = cumule(absences.map((a) => joursDus(a, occ, mois, regles, depuis)), depuis), deja = cumule(accorde, depuis);
  /** @type {Detail} */
  const detail = {};
  const lignes = [], manque = new Set();
  let jc = 0, js = 0, courses = 0, services = 0;
  for (const m of [...new Set([...Object.keys(du), ...Object.keys(deja)])].sort()) {
    const d = du[m] || { c: 0, s: 0 }, x = deja[m] || { c: 0, s: 0 };
    const c = d.c - x.c, s = d.s - x.s;
    if (!c && !s) continue;
    // Mois déjà régularisé en partie : même forfait qu'à l'époque, même si le contrat a changé depuis.
    const fc = x.fc ?? forfaits.courses, fs = x.fs ?? forfaits.services;
    const base = regles.baseJours === "reels" ? joursDuMois(m) : Number(regles.baseJours);
    if (c && fc == null) manque.add("Courses");
    if (s && fs == null) manque.add("Services");
    const mc = arrondi(((fc || 0) * c) / base), ms = arrondi(((fs || 0) * s * regles.tauxServices) / base);
    detail[m] = { c, s, fc: fc ?? null, fs: fs ?? null };
    jc += c; js += s; courses += mc; services += ms;
    if (c) lignes.push(`Courses, ${libelleMois(m)} : ${c} jour${Math.abs(c) > 1 ? "s" : ""} × ${euros(fc)} / ${base} = ${euros(mc)}`);
    if (s) lignes.push(`Services, ${libelleMois(m)} : ${s} jour${Math.abs(s) > 1 ? "s" : ""} × ${euros(fs)} / ${base} × ${Math.round(regles.tauxServices * 100)} % = ${euros(ms)}`);
  }
  return { jc, js, courses: arrondi(courses), services: arrondi(services), detail, lignes, manque: [...manque], vide: !jc && !js };
}
export const euros = (/** @type {number|null|undefined} */ n) => (n == null ? "forfait manquant" : n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, " ") + " €");

/** Séjours successifs d'une même personne, du plus récent au plus ancien : un transfert de chambre ne fait pas un nouveau contrat. */
function chaine(/** @type {any} */ occ, /** @type {any[]} */ toutes) {
  let o = occ;
  const suite = [occ];
  for (let garde = 0; garde < 20; garde++) {
    const prec = toutes.find((x) => x.id !== o.id && x.sortie === o.entree && x.entree < o.entree && (x.motifSortie === "Transfert chambre" || /^Transfert/.test(x.raisons || "")) && x.seniors.some((/** @type {string} */ s) => o.seniors.includes(s)));
    if (!prec) break;
    o = prec; suite.push(o);
  }
  return suite;
}
/** Date d'entrée d'origine, avant les éventuels transferts de chambre. */
export const entreeOrigine = (/** @type {any} */ occ, /** @type {any[]} */ toutes) => chaine(occ, toutes).at(-1).entree;
export const regime = (/** @type {string} */ entree, regles = REGLES) => (entree >= regles.nouveauxContrats ? "Nouveau contrat" : "Ancien contrat");
/** Régime d'un séjour : l'exception notée dans OCCUPATIONS (« Règle absence »), sinon la date d'entrée d'origine. */
export function regimeSejour(/** @type {any} */ occ, /** @type {any[]} */ toutes, regles = REGLES) {
  const suite = chaine(occ, toutes), exception = suite.find((o) => o.regleAbsence);
  return exception ? exception.regleAbsence : regime(suite.at(-1).entree, regles);
}

/** Jours de présence et d'absence d'un séjour sur un mois (le jour de départ et le jour de retour comptent présents). */
export function presence(/** @type {Periode} */ occ, /** @type {Absence[]} */ absences, /** @type {string} */ mois, /** @type {string} */ aujourdhui) {
  let sejour = 0, absent = 0;
  for (let j = mois + "-01"; moisDe(j) === mois; j = decale(j, 1)) {
    if (j < occ.entree || (occ.sortie && j >= occ.sortie)) continue;
    sejour++;
    if (absences.some((a) => !a.annulee && j > a.depart && (a.retour ? j < a.retour : j <= aujourdhui))) absent++;
  }
  return { sejour, absent, present: sejour - absent };
}
