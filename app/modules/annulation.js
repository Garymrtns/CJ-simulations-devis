import { affiche } from "/app/commun.js";
// Module « Annuler une arrivée prévue » : l'occupation est conservée, sortie = entrée, raison notée.
import { moduleSejour, $, choix, dateFr } from "/app/modules/sejours.js";
// Liste validée par Gary le 29/12/2026.
const RAISONS = ["La famille a choisi une autre solution", "Raison de santé", "Raison financière", "Report sans date", "Décès", "Autre"];
let raison = "", devenir = "À recycler";
moduleSejour({
  module: "annulation", titre: "Annuler une arrivée prévue", sousTitre: "Une arrivée prévue n'aura pas lieu.", quand: "prevues", libelleConjoint: "Annuler aussi l'arrivée du conjoint",
  formulaire: `<div class="carte"><h2>Pourquoi ?</h2><div class="champ"><label>Raison</label><div class="choix" id="raison"></div></div>
    <div class="champ" id="b-precision" hidden><label>Précision</label><input id="precision"></div>
    <div class="champ"><label>Que devient le prospect ?</label><div class="choix" id="devenir"></div><p class="aide-champ">Le devis relié passe en « Refusé ».</p></div></div>`,
  init() {
    choix($("raison"), RAISONS.map((x) => [x, x]), "", (v) => { raison = v; affiche($("b-precision"), !(v !== "Autre")); });
    choix($("devenir"), [["À recycler", "À recycler (on le relancera)"], ["Abandonné", "Abandonné"]], "À recycler", (v) => { devenir = v; });
  },
  prepare(etat, conj) {
    const r = raison === "Autre" ? "Autre : " + $("precision").value.trim() : raison;
    const erreurs = [...(raison ? [] : ["Raison à choisir."]), ...(raison === "Autre" && !$("precision").value.trim() ? ["Précisez la raison."] : [])];
    return { erreurs, alertes: ["L'occupation reste dans Notion (sortie le jour de l'entrée, raison « Arrivée annulée »). Rien n'est supprimé."],
      lignes: [["Arrivée annulée", `${etat.occ.senior.nom}${conj ? " et son conjoint" : ""}, prévue le ${dateFr(etat.occ.entree)}`], ["Chambre libérée", etat.occ.chambre ? etat.occ.chambre.maison + ", " + etat.occ.chambre.numero : "—"], ["Raison", r], ["Prospect", devenir]],
      corps: { occupationId: etat.occ.id, conjointOccupationId: conj ? conj.id : null, raison: r, devenirProspect: devenir } };
  },
});
