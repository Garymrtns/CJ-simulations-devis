// @ts-check
// Absences et remises : lecture de Notion et calcul d'un mois de facturation. Aucune écriture ici.
import { requete, lit, occupation, schema, COLONNES_OCC } from "./notion-app.js";
import * as A from "../../app/remises.js";

export const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
/** Premier mois d'absence suivi par l'outil : avant, les remises ont été faites avec l'ancienne méthode. */
export const debutSuivi = () => (A.estMois(process.env.REMISES_DEBUT) ? /** @type {string} */ (process.env.REMISES_DEBUT) : "2026-12");

/** @param {any} p */
export const lisAbsence = (p) => ({
  id: p.id, url: p.url, motif: lit(p, "Motif"), depart: lit(p, "Jour de départ"), retour: lit(p, "Jour de retour"),
  annulee: lit(p, "Statut") === "Annulée", commentaire: lit(p, "Commentaire") || "", occupationId: (lit(p, "OCCUPATION") || [])[0] || null,
});
/** @param {string} occupationId */
export async function absencesDuSejour(occupationId) {
  return (await requete("ABSENCES", { property: "OCCUPATION", relation: { contains: occupationId } })).map(lisAbsence).filter((a) => a.depart);
}

/** @param {any} p */
export function lisAjustement(p) {
  let detail = {};
  try { detail = JSON.parse(lit(p, "Détail technique") || "{}"); } catch { /* ligne modifiée à la main : traitée plus bas */ detail = null; }
  return {
    id: p.id, url: p.url, cree: p.created_time || "", mois: (lit(p, "Mois facturé") || "").slice(0, 7), statut: lit(p, "Statut"), occupationId: (lit(p, "OCCUPATION") || [])[0] || null,
    remiseCourses: lit(p, "Remise courses") || 0, remiseServices: lit(p, "Remise services") || 0, courses: lit(p, "Courses calculées") || 0, services: lit(p, "Services calculés") || 0,
    jc: lit(p, "Jours déduits courses") || 0, js: lit(p, "Jours déduits services") || 0, texte: lit(p, "Détail du calcul") || "", commentaire: lit(p, "Commentaire") || "",
    validePar: lit(p, "Validé par") || "", fige: A.STATUTS_FIGES.includes(lit(p, "Statut")), detail,
  };
}

/**
 * Toutes les lignes de remise d'un mois facturé et les jours de présence du mois précédent.
 * @param {string} mois  mois facturé, AAAA-MM
 * @param {() => Promise<any[]>} parc  chambres avec leur maison (recherche.js)
 */
export async function moisDeFacturation(mois, parc) {
  const auj = aujourdhui(), precedent = A.decaleMois(mois, -1);
  // Fenêtre glissante de 6 mois : les corrections plus anciennes se font à la main.
  const six = A.decaleMois(mois, -6), depuis = six > debutSuivi() ? six : debutSuivi();
  const colonnesOcc = [...COLONNES_OCC, "Services appliqués", "Courses appliquées"];
  // Sans cette case, tout le monde passerait aux nouvelles règles sans que personne ne le voie : on s'arrête.
  if (!(await schema("SENIORS"))[A.COCHE_ANCIENNES]) throw new Error(`Case « ${A.COCHE_ANCIENNES} » absente de la base SENIORS : calcul impossible.`);
  const [occPages, absPages, ajuPages, seniors, chambres] = await Promise.all([
    requete("OCCUPATIONS", { or: [{ property: "Date Sortie", date: { is_empty: true } }, { property: "Date Sortie", date: { on_or_after: depuis + "-01" } }] }, undefined, 3000, colonnesOcc),
    requete("ABSENCES", { or: [{ property: "Jour de retour", date: { is_empty: true } }, { property: "Jour de retour", date: { on_or_after: depuis + "-01" } }] }, undefined, 3000),
    requete("AJUSTEMENTS", { property: "Mois facturé", date: { on_or_after: depuis + "-01" } }, undefined, 3000),
    requete("SENIORS", undefined, undefined, 5000, ["NOM Prénom", A.COCHE_ANCIENNES]),
    parc(),
  ]);
  const noms = new Map(seniors.map((s) => [s.id, lit(s, "NOM Prénom")]));
  const anciens = new Set(seniors.filter((s) => lit(s, A.COCHE_ANCIENNES)).map((s) => s.id));
  const ch = new Map(chambres.map((c) => [c.id, c]));
  const occs = occPages.map((p) => ({ ...occupation(p), services: lit(p, "Services appliqués"), courses: lit(p, "Courses appliquées") })).filter((o) => o.entree && !(o.sortie && o.sortie === o.entree));
  const parOcc = new Map(occs.map((o) => [o.id, o]));
  const absences = absPages.map(lisAbsence).filter((a) => a.depart && a.occupationId);
  const ajus = ajuPages.map(lisAjustement).filter((a) => a.occupationId && a.mois);
  const grouper = (/** @type {any[]} */ l) => { const m = new Map(); for (const x of l) m.set(x.occupationId, [...(m.get(x.occupationId) || []), x]); return m; };
  const absPar = grouper(absences), ajuPar = grouper(ajus);

  const lignes = [], alertes = [];
  for (const id of new Set([...absPar.keys(), ...ajuPar.keys()])) {
    const o = parOcc.get(id);
    if (!o) continue;
    const c = ch.get(o.chambres[0]), siennes = absPar.get(id) || [], ajustements = ajuPar.get(id) || [];
    // Ligne du mois : la validée d'abord, sinon la plus ancienne (deux ouvertures simultanées peuvent créer un doublon).
    const duMois = ajustements.filter((a) => a.mois === mois).sort((a, b) => Number(b.fige) - Number(a.fige) || a.cree.localeCompare(b.cree));
    const ligne = duMois[0] || null;
    const figees = ajustements.filter((a) => a.fige);
    const nom = o.seniors.map((s) => noms.get(s)).filter(Boolean).join(" et ") || o.numero || "Colocataire ?";
    const anciennes = o.seniors.some((s) => anciens.has(s));
    const identite = { occupationId: id, seniors: o.seniors, nom, maison: c ? c.maison : "Maison à vérifier", chambre: c ? c.numero : "", numero: o.numero, forfaits: { courses: o.courses, services: o.services },
      regime: A.regime(anciennes), absences: siennes.filter((a) => !a.annulee).map(({ id, url, motif, depart, retour }) => ({ id, url, motif, depart, retour, jours: A.joursPleins({ motif: motif || "", depart, retour }) })) };
    if (figees.some((a) => a.detail === null)) { lignes.push({ ...identite, statut: "Bloqué", ajustementId: null, erreur: "La colonne « Détail technique » d'une ligne validée a été modifiée dans Notion : calcul impossible." }); continue; }
    const calcul = (/** @type {any[]} */ accordees) => A.calculeRemise({ absences: /** @type {any} */ (siennes), occ: o, mois, accorde: accordees.map((a) => a.detail), forfaits: { courses: o.courses, services: o.services }, anciennes, depuis });
    if (ligne && ligne.fige) {
      const ecart = calcul(figees.filter((a) => a.mois <= mois));
      lignes.push({ ...identite, ...ligne, ajustementId: ligne.id, lignes: ligne.texte.split("\n").filter(Boolean), manque: [], posterieur: figees.some((a) => a.mois > mois), ecartSuivant: ecart.vide ? null : { courses: ecart.courses, services: ecart.services } });
      continue;
    }
    // Un mois postérieur déjà validé a absorbé ces jours : on ne propose plus rien sur celui-ci.
    if (figees.some((a) => a.mois > mois)) continue;
    const k = calcul(figees);
    if (k.vide && !ligne) continue;
    lignes.push({ ...identite, statut: "À valider", ajustementId: ligne ? ligne.id : null, ancien: ligne, jc: k.jc, js: k.js, courses: k.courses, services: k.services, remiseCourses: k.courses, remiseServices: k.services, detail: k.detail, lignes: k.lignes, manque: k.manque, commentaire: ligne ? ligne.commentaire : "" });
  }
  for (const a of absences) {
    const o = parOcc.get(a.occupationId), nom = o ? o.seniors.map((/** @type {string} */ s) => noms.get(s)).join(" et ") : "";
    if (!o || a.annulee) continue;
    if (!a.retour && a.depart < A.decaleMois(auj.slice(0, 7), -1) + "-01") alertes.push(`${nom} : absent depuis le ${fr(a.depart)}, retour toujours inconnu. Est-ce encore le cas ?`);
    if (o.sortie && (!a.retour || a.retour > o.sortie)) alertes.push(`${nom} : l'absence dépasse la fin du séjour (${fr(o.sortie)}). En cas de transfert de chambre, saisissez la suite de l'absence sur le nouveau séjour.`);
  }
  const presences = occs.filter((o) => o.entree <= A.finDeMois(precedent) && (!o.sortie || o.sortie > precedent + "-01")).map((o) => {
    const c = ch.get(o.chambres[0]);
    return { occupationId: o.id, nom: o.seniors.map((s) => noms.get(s)).filter(Boolean).join(" et ") || o.numero, maison: c ? c.maison : "Maison à vérifier", chambre: c ? c.numero : "", courses: o.courses, forfaitsIncomplets: o.courses == null || o.services == null, ...A.presence(o, /** @type {any} */ (absPar.get(o.id) || []), precedent, auj) };
  });
  const tri = (/** @type {any} */ x, /** @type {any} */ y) => x.maison.localeCompare(y.maison, "fr") || x.nom.localeCompare(y.nom, "fr");
  return { mois, moisPresence: precedent, lignes: lignes.sort(tri), presences: presences.sort(tri), alertes };
}
const fr = (/** @type {string} */ d) => d.split("-").reverse().join("/");
