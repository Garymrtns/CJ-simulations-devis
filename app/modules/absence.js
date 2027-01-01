import { affiche, api } from "/app/commun.js";
// Module « Absence d'un colocataire » : départ temporaire, puis retour sur la même absence.
import { moduleSejour, $, esc, choix, dateFr } from "/app/modules/sejours.js";
import * as A from "/app/remises.js";

let connues = [], choisie = null, motif = "", retourConnu = "", annuler = false;
const jours = (n) => `${n} jour${n > 1 ? "s" : ""} plein${n > 1 ? "s" : ""}`;
const periode = (a) => `Depuis le ${dateFr(a.depart)}${a.retour ? ", retour le " + dateFr(a.retour) + " (" + jours(A.joursPleins(a)) + ")" : ", retour inconnu"}`;

moduleSejour({
  module: "absence", titre: "Absence d'un colocataire", sousTitre: "Notez le départ dès que vous le connaissez. Complétez la même absence au retour.", quand: "en-cours", libelleConjoint: "Le conjoint est absent aux mêmes dates",
  formulaire: `<div class="carte" id="b-connues" hidden><h2>Absences déjà notées</h2><ul class="resultats" id="connues"></ul></div>
    <div class="carte"><h2 id="t-form">Nouvelle absence</h2>
      <div id="b-saisie">
        <div class="champ"><label>Motif</label><div class="choix" id="motif"></div></div>
        <div class="grille-2"><div class="champ"><label for="depart">Dernier jour présent dans la maison</label><input type="date" id="depart"></div>
          <div class="champ"><label>Le retour</label><div class="choix" id="retour-connu"></div></div>
          <div class="champ" id="b-retour" hidden><label for="retour">Jour du retour</label><input type="date" id="retour"></div></div>
        <p class="encadre info" id="duree" hidden></p>
        <div class="champ"><label for="commentaire">Commentaire <span style="font-weight:400;color:var(--sourdine)">(facultatif)</span></label><textarea id="commentaire" maxlength="500"></textarea></div>
      </div>
      <p class="encadre attention" id="b-annuler" hidden>Cette absence sera annulée. Elle reste visible dans Notion et n'ouvre plus droit à aucune remise.</p>
      <div class="actions" id="b-modif" hidden><button type="button" class="bouton second" id="nouvelle">Noter une autre absence</button><button type="button" class="bouton second" id="annuler">Annuler cette absence</button></div>
    </div>`,
  async init(etat) {
    connues = (await api("/api/remises?sejour=" + encodeURIComponent(etat.occ.id))).absences;
    affiche($("b-connues"), connues.length > 0);
    $("connues").innerHTML = connues.map((a, i) => `<li><button type="button" data-i="${i}">${esc(a.motif || "Motif ?")}<small>${esc(periode(a))} · ${a.retour ? "modifier" : "noter le retour"}</small></button></li>`).join("");
    $("connues").onclick = (e) => { const b = e.target.closest("button"); if (b) remplit(connues[+b.dataset.i]); };
    $("nouvelle").onclick = () => remplit(null);
    $("annuler").onclick = () => { annuler = !annuler; affiche($("b-saisie"), !annuler); affiche($("b-annuler"), annuler); $("annuler").textContent = annuler ? "Ne pas annuler" : "Annuler cette absence"; };
    for (const id of ["depart", "retour"]) $(id).oninput = duree;
    // Une absence sans retour attend presque toujours… son retour : elle s'ouvre directement.
    remplit(connues.find((a) => !a.retour) || null);
  },
  prepare(etat, conj) {
    const a = { id: choisie ? choisie.id : null, motif, depart: $("depart").value, retour: retourConnu === "oui" ? $("retour").value || null : null };
    const corps = { occupationId: etat.occ.id, conjointOccupationId: conj && !choisie ? conj.id : null, absenceId: a.id, motif, depart: a.depart, retour: a.retour, commentaire: $("commentaire").value.trim(), annuler };
    if (annuler) return { erreurs: [], lignes: [["Colocataire", etat.occ.senior.nom], ["Absence", periode(choisie)], ["Action", "Annulation"]], corps };
    const erreurs = [...(retourConnu ? [] : ["Précisez si la date de retour est connue."]), ...(retourConnu === "oui" && !a.retour ? ["Jour du retour à saisir."] : []), ...A.controleAbsence(a, etat.occ, connues)];
    const n = a.retour ? A.joursPleins(a) : null;
    const avant = choisie || null;
    const ligne = (l, x, y) => (avant ? [l, x, y] : [l, y]);
    return { erreurs, corps, lignes: [["Colocataire", etat.occ.senior.nom + (corps.conjointOccupationId ? " et son conjoint" : "")], ligne("Motif", avant && avant.motif, motif), ligne("Dernier jour présent", avant && dateFr(avant.depart), dateFr(a.depart)),
      ligne("Jour du retour", avant && (avant.retour ? dateFr(avant.retour) : "Inconnu"), a.retour ? dateFr(a.retour) : "Inconnu"), ["Absence comptée", n == null ? "Au fur et à mesure, tant que le retour est inconnu" : jours(n)]],
      alertes: conj && choisie ? ["Le retour du conjoint se note séparément, sur sa propre absence."] : [] };
  },
});

function remplit(a) {
  choisie = a; motif = a ? a.motif : ""; annuler = false;
  retourConnu = a ? "oui" : "";
  $("t-form").textContent = a ? (a.retour ? "Modifier l'absence" : "Noter le retour") : "Nouvelle absence";
  $("depart").value = a ? a.depart : ""; $("retour").value = a && a.retour ? a.retour : ""; $("commentaire").value = a ? a.commentaire : "";
  choix($("motif"), A.MOTIFS_ABSENCE.map((m) => [m, m]), motif, (v) => { motif = v; });
  choix($("retour-connu"), [["oui", "Date connue"], ["non", "Encore inconnu"]], retourConnu, (v) => { retourConnu = v; affiche($("b-retour"), v === "oui"); duree(); });
  affiche($("b-retour"), retourConnu === "oui"); affiche($("b-modif"), !!a); affiche($("b-saisie"), true); affiche($("b-annuler"), false);
  $("annuler").textContent = "Annuler cette absence";
  const conj = $("avec-conjoint"); if (conj) affiche(conj.closest("label"), !a);
  duree();
}
function duree() {
  const a = { depart: $("depart").value, retour: $("retour").value, motif }, ok = retourConnu === "oui" && a.depart && a.retour && a.retour > a.depart;
  affiche($("duree"), ok);
  if (ok) $("duree").textContent = `${jours(A.joursPleins(a))} d'absence. Le jour du départ et le jour du retour ne comptent pas.`;
}
