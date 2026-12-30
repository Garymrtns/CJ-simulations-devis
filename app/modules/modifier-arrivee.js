import { affiche } from "/app/commun.js";
// Module « Modifier une arrivée prévue » : date, chambre, type ou fin d'une arrivée pas encore effective.
import { moduleSejour, $, dateFr, R, selecteurChambre, libelleChambre, chambreParId, verifiePeriode, LIBELLE_TYPE } from "/app/modules/sejours.js";
import { blocSejour } from "/app/composants.js";
let CH = null, S = null;
moduleSejour({
  module: "modifier-arrivee", titre: "Modifier une arrivée prévue", sousTitre: "Changer la date, la chambre ou le séjour d'une arrivée qui n'a pas encore eu lieu.", quand: "prevues", libelleConjoint: "Le conjoint suit la même modification",
  formulaire: `<div class="carte"><h2>Chambre</h2><div id="ch"></div></div><div class="carte" id="sej"></div>
    <div class="carte"><div class="champ"><label>Raison du changement <span style="font-weight:400;color:var(--sourdine)">(facultatif)</span></label><input id="raison"></div></div>
    <p class="encadre" id="dispo" hidden></p>`,
  async init(etat) {
    const o = etat.occ;
    CH = await selecteurChambre($("ch"), { onChange: () => montre(etat), ignorer: etat.occ.id });
    if (o.chambres[0]) CH.fixe(o.chambres[0]);
    S = blocSejour($("sej"), { titre: "Séjour prévu", onChange: () => montre(etat) });
    S.remplit({ type: o.type, entree: o.entree, fin: o.fin || o.sortie || undefined });
  },
  prepare(etat, conj) {
    const o = etat.occ, s = S.lit(), c = CH.valeur();
    const v = verifiePeriode(c, s.entree, R.estCourt(s.type) ? s.fin : null, [o.id, ...(conj ? [conj.id] : [])]);
    const erreurs = [...(c ? [] : ["Chambre à choisir."]), ...R.controleSejour(s), ...(s.entree < new Date().toISOString().slice(0, 10) ? ["La date d'entrée est déjà passée."] : []), ...(v && !v.ok ? [v.texte] : [])];
    return { erreurs,
      lignes: [["Colocataire", o.senior.nom + (conj ? " et son conjoint" : "")], ["Chambre", libelleChambre(chambreParId(o.chambres[0])), libelleChambre(chambreParId(c))],
        ["Date d'entrée", dateFr(o.entree), dateFr(s.entree)], ["Type de séjour", o.type, s.type], ["Date de fin", dateFr(o.fin || o.sortie), R.estCourt(s.type) ? dateFr(s.fin) : "Aucune"]],
      corps: { occupationId: o.id, conjointOccupationId: conj ? conj.id : null, chambreId: c, type: s.type, entree: s.entree, fin: R.estCourt(s.type) ? s.fin : null, raison: $("raison").value } };
  },
});
function montre(etat) {
  if (!CH || !S) return;
  const s = S.lit(), v = verifiePeriode(CH.valeur(), s.entree, R.estCourt(s.type) ? s.fin : null, [etat.occ.id]), el = $("dispo");
  affiche(el, !(!v)); if (v) { el.className = "encadre " + (v.ok ? "ok" : "erreur"); el.textContent = v.texte; }
}
