import { affiche } from "/app/commun.js";
// Module « Modifier un séjour / prolonger ».
import { moduleSejour, $, choix, dateFr, R, verifiePeriode, LIBELLE_TYPE } from "/app/modules/sejours.js";
let nature = "", prol = "", type = "";
moduleSejour({
  module: "sejour", titre: "Modifier un séjour / prolonger", sousTitre: "Prolonger un court séjour, changer le type de séjour.", quand: "actives", libelleConjoint: "Même modification pour le conjoint",
  formulaire: `<div class="carte"><h2>Que faut-il changer ?</h2><div class="choix" id="nature"></div>
    <div id="b-prol" hidden style="margin-top:14px"><div class="champ"><label>Prolonger de</label><div class="choix" id="prol"></div></div>
      <div class="champ" id="b-date-prol" hidden><label>Nouvelle date de fin</label><input type="date" id="fin-prol"></div></div>
    <div id="b-type" hidden style="margin-top:14px"><div class="champ"><label>Nouveau type de séjour</label><div class="choix" id="type"></div></div>
      <div class="champ" id="b-fin-type" hidden><label>Date de fin</label><input type="date" id="fin-type"></div>
      <div class="champ"><label>Date d'effet <span style="font-weight:400;color:var(--sourdine)">(facultative)</span></label><input type="date" id="effet"></div></div>
    <p class="encadre" id="dispo" hidden></p></div>`,
  init(etat) {
    const court = R.estCourt(etat.occ.type);
    choix($("nature"), [...(court ? [["prolongation", "Prolonger le séjour"]] : []), ["type", "Changer le type de séjour"]], "", (v) => { nature = v; affiche($("b-prol"), !(v !== "prolongation")); affiche($("b-type"), !(v !== "type")); });
    choix($("prol"), [...R.PROLONGATIONS.map(([l]) => [l, l]), ["date", "Jusqu'à une date"]], "", (v) => { prol = v; affiche($("b-date-prol"), !(v !== "date")); montre(etat); });
    choix($("type"), R.TYPES_SEJOUR.filter((t) => t !== etat.occ.type).map((t) => [t, LIBELLE_TYPE[t]]), "", (v) => { type = v; affiche($("b-fin-type"), !(!R.estCourt(v))); montre(etat); });
    document.getElementById("form").addEventListener("input", () => montre(etat));
  },
  prepare(etat, conj) {
    const o = etat.occ, finAvant = o.fin || o.sortie;
    const fin = nouvelleFin(o);
    const v = verifie(etat, conj);
    const erreurs = [...(nature ? [] : ["Choisissez ce qu'il faut changer."]),
      ...(nature === "prolongation" && (!R.estDate(fin) || (finAvant && fin <= finAvant)) ? ["La nouvelle date de fin doit être après la fin actuelle."] : []),
      ...(nature === "type" && !type ? ["Nouveau type de séjour à choisir."] : []), ...(nature === "type" && R.estCourt(type) && !R.estDate(fin) ? ["Date de fin à saisir."] : []),
      ...(v && !v.ok ? [v.texte] : [])];
    const lignes = nature === "prolongation" ? [["Date de fin", finAvant ? dateFr(finAvant) : "—", dateFr(fin)]] : [["Type de séjour", o.type, type], ["Date de fin", finAvant ? dateFr(finAvant) : "Aucune", fin ? dateFr(fin) : "Aucune"]];
    return { erreurs, lignes: [["Colocataire", o.senior.nom + (conj ? " et son conjoint" : "")], ...lignes],
      corps: { occupationId: o.id, conjointOccupationId: conj ? conj.id : null, nature, choix: prol, fin, type, dateEffet: $("effet").value || null } };
  },
});
function nouvelleFin(o) {
  if (nature === "prolongation") return prol === "date" ? $("fin-prol").value : R.prolonge(o.fin || o.sortie, prol);
  return R.estCourt(type) ? $("fin-type").value : null;
}
function verifie(etat, conj) {
  const o = etat.occ, fin = nouvelleFin(o);
  if (!nature || (nature === "prolongation" && !fin) || !o.chambres[0]) return null;
  return verifiePeriode(o.chambres[0], o.entree, fin, [o.id, ...(conj ? [conj.id] : [])]);
}
function montre(etat) {
  const v = verifie(etat, null), el = $("dispo");
  affiche(el, !(!v)); if (v) { el.className = "encadre " + (v.ok ? "ok" : "erreur"); el.textContent = v.texte; }
}
