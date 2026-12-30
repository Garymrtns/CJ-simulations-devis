import { affiche } from "/app/commun.js";
// Module « Départ » : date contractuelle de fin de préavis, motif, conjoint.
import { moduleSejour, $, choix, dateFr, R } from "/app/modules/sejours.js";
let motif = "";
moduleSejour({
  module: "depart", titre: "Départ", sousTitre: "Enregistrer une sortie.", quand: "en-cours", libelleConjoint: "Le conjoint part aussi",
  formulaire: `<div class="carte"><h2>Quand et pourquoi ?</h2>
    <div class="champ"><label>Date de départ contractuelle (fin de préavis)</label><input type="date" id="date"></div>
    <label style="display:flex;gap:8px;align-items:flex-start;margin-bottom:14px"><input type="checkbox" id="preavis" style="width:auto;margin-top:4px"> Je confirme que cette date est la fin du préavis prévue au contrat.</label>
    <div class="champ"><label>Motif</label><div class="choix" id="motif"></div></div>
    <label id="b-rendue" hidden style="display:flex;gap:8px;align-items:flex-start;margin-bottom:14px"><input type="checkbox" id="rendue" style="width:auto;margin-top:4px"> La chambre est rendue (hospitalisation sans retour prévu).</label>
    <div class="champ"><label>Raisons détaillées <span style="font-weight:400;color:var(--sourdine)">(facultatif, restent dans Notion)</span></label><textarea id="raisons"></textarea></div></div>`,
  init() {
    choix($("motif"), R.MOTIFS_DEPART.map((x) => [x, x]), "", (v) => { motif = v; affiche($("b-rendue"), !(v !== "Hospitalisation")); });
    $("date").onchange = () => { $("preavis").checked = false; }; // toute nouvelle date doit être reconfirmée
  },
  prepare(etat, conj) {
    const d = $("date").value;
    const erreurs = [...(R.estDate(d) ? [] : ["Date de départ à saisir."]), ...(R.estDate(d) && d <= etat.occ.entree ? ["Le départ doit être après l'entrée."] : []),
      ...($("preavis").checked ? [] : ["Confirmez la fin de préavis."]), ...(motif ? [] : ["Motif à choisir."]),
      ...(motif === "Hospitalisation" && !$("rendue").checked ? ["Hospitalisation : confirmez que la chambre est rendue."] : [])];
    return { erreurs, lignes: [["Colocataire", etat.occ.senior.nom + (conj ? " et son conjoint" : "")], ["Date de sortie", dateFr(d)], ["Motif", motif], ["Chambre libérée", etat.occ.chambre ? etat.occ.chambre.maison + ", " + etat.occ.chambre.numero : "—"]],
      corps: { occupationId: etat.occ.id, conjointOccupationId: conj ? conj.id : null, date: d, confirmePreavis: $("preavis").checked, motif, chambreRendue: $("rendue").checked, raisons: $("raisons").value } };
  },
});
