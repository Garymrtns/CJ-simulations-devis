import { affiche } from "/app/commun.js";
// Module « Transfert de chambre » : seul, avec le conjoint, ou pour rejoindre le conjoint.
import { moduleSejour, $, choix, aujourdhui, dateFr, R, selecteurChambre, libelleChambre, chambreParId, verifiePeriode, LIBELLE_TYPE } from "/app/modules/sejours.js";
// Liste validée par Gary le 29/12/2026.
const RAISONS = ["Demande du colocataire ou de la famille", "Chambre plus adaptée à l'autonomie", "Rapprochement du conjoint", "Organisation de la maison", "Autre"];
let CH = null, raison = "";
moduleSejour({
  module: "transfert", titre: "Transfert de chambre", sousTitre: "Changer un colocataire de chambre.", quand: "en-cours", libelleConjoint: "Le conjoint déménage aussi",
  formulaire: `<div class="carte"><h2>Vers quelle chambre ?</h2><div id="ch"></div><div id="rejoindre"></div></div>
    <div class="carte"><h2>Quand et pourquoi ?</h2><div class="champ"><label>Date du transfert</label><input type="date" id="date" value="${aujourdhui()}"></div>
      <div class="champ"><label>Raison</label><div class="choix" id="raison"></div></div><div class="champ" id="b-prec" hidden><label>Précision</label><input id="prec"></div></div>
    <p class="encadre" id="dispo" hidden></p>`,
  async init(etat) {
    // La plupart des transferts se font dans la même maison : elle est présélectionnée (modifiable).
    const actuelle = chambreParId(etat.occ.chambres[0]);
    CH = await selecteurChambre($("ch"), { exclure: etat.occ.chambres[0], etiquette: "Nouvelle chambre", maison: actuelle ? actuelle.maison : null, onChange: () => montre(etat) });
    choix($("raison"), RAISONS.map((x) => [x, x]), "", (v) => { raison = v; affiche($("b-prec"), !(v !== "Autre")); });
    $("date").oninput = () => montre(etat);
  },
  prepare(etat, conj) {
    const o = etat.occ, c = CH.valeur(), d = $("date").value;
    const rejoindre = cibleConjoint(etat, c);
    const fin = R.estCourt(o.type) ? o.fin || o.sortie : null;
    const v = c ? verifiePeriode(c, d, fin, rejoindre ? [rejoindre.id] : []) : null;
    const r = raison === "Autre" ? "Autre : " + $("prec").value.trim() : raison;
    const erreurs = [...(c ? [] : ["Nouvelle chambre à choisir."]), ...(R.estDate(d) ? [] : ["Date du transfert à saisir."]),
      ...(R.estDate(d) && d <= o.entree ? ["Le transfert doit être après l'entrée."] : []), ...(R.estDate(d) && d < R.decale(aujourdhui(), -30) ? ["Date trop ancienne (plus de 30 jours)."] : []),
      ...(raison ? [] : ["Raison à choisir."]), ...(v && !v.ok ? [v.texte] : [])];
    return { erreurs, alertes: ["Le séjour actuel sera clos (motif « Transfert chambre ») et un nouveau séjour créé. Les prix sont à compléter dans le suivi de facturation."],
      lignes: [["Colocataire", o.senior.nom + (conj ? " et son conjoint" : "") + (rejoindre ? " (rejoint son conjoint)" : "")], ["Chambre", libelleChambre(chambreParId(o.chambres[0])), libelleChambre(chambreParId(c))], ["Date", dateFr(d)], ["Raison", r]],
      corps: { occupationId: o.id, conjointOccupationId: conj ? conj.id : null, rejoindreOccupationId: rejoindre ? rejoindre.id : null, chambreId: c, date: d, raison: r } };
  },
});
/** Le conjoint occupe-t-il déjà la chambre visée ? Alors on le rejoint (couple dans la même chambre). */
function cibleConjoint(etat, chambreId) {
  return etat.conjoint && etat.conjoint.chambres[0] === chambreId ? etat.conjoint : null;
}
function montre(etat) {
  const c = CH && CH.valeur(); if (!c) return;
  const rej = cibleConjoint(etat, c);
  $("rejoindre").innerHTML = rej ? '<p class="encadre info">Le conjoint occupe déjà cette chambre : le colocataire le rejoint (les deux séjours seront marqués « Couple »).</p>' : "";
  const o = etat.occ, v = verifiePeriode(c, $("date").value, R.estCourt(o.type) ? o.fin || o.sortie : null, rej ? [rej.id] : []), el = $("dispo");
  affiche(el, !(!v)); if (v) { el.className = "encadre " + (v.ok ? "ok" : "erreur"); el.textContent = v.texte; }
}
