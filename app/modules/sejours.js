// Modules « Vie du séjour » et « Modifier / annuler une arrivée » : même squelette.
// Chaque module choisit un séjour (occupation), puis remplit son propre formulaire.
import { garde } from "/app/commun.js";
import { page, $, esc, choix, aujourdhui, dateFr, R, parc, selecteurChambre, libelleChambre, chambreParId, verifiePeriode, finalisation, chercheOccupation, LIBELLE_TYPE } from "/app/composants.js";

/**
 * @param {{module: string, titre: string, sousTitre: string, quand: string, formulaire: string, init: Function, prepare: Function}} m
 */
export async function moduleSejour(m) {
  page(`<h1>${esc(m.titre)}</h1><p class="sous-titre">${esc(m.sousTitre)} <a class="lien-aide" href="https://www.notion.so" target="_blank" rel="noopener">Aide</a></p>
    <div class="carte"><h2>Qui ?</h2><div class="champ"><label>Rechercher le colocataire</label><input id="q" autocomplete="off" placeholder="Nom de famille"><ul class="resultats" id="res" hidden></ul></div>
      <div id="choisi"></div></div>
    <div id="form" hidden>${m.formulaire}</div><div id="fin" hidden></div>`);
  await garde(m.module);
  await parc();
  const etat = { occ: null, conjoint: null };
  chercheOccupation($("q"), $("res"), m.quand, async (o, conjoint) => {
    etat.occ = o; etat.conjoint = conjoint;
    $("choisi").innerHTML = `<p class="encadre info"><b>${esc(o.senior.nom)}</b> · ${esc(o.chambre ? o.chambre.maison + ", " + o.chambre.numero : "chambre ?")} · ${esc(LIBELLE_TYPE[o.type] || o.type || "type ?")}<br>
      Entrée le ${dateFr(o.entree)}${o.sortie ? " · sortie le " + dateFr(o.sortie) : ""} · ${esc(o.numero || "")}</p>`
      + (conjoint ? `<label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="avec-conjoint" style="width:auto"> ${esc(m.libelleConjoint || "Le conjoint est aussi concerné")} (${esc(conjoint.chambre ? conjoint.chambre.numero : "")})</label>` : "");
    $("form").hidden = false; $("fin").hidden = false;
    await m.init(etat);
  });
  finalisation($("fin"), m.module, () => {
    if (!etat.occ) return { erreurs: ["Choisissez d'abord le colocataire."] };
    const conj = $("avec-conjoint") && $("avec-conjoint").checked ? etat.conjoint : null;
    return m.prepare(etat, conj);
  });
}
export { $, esc, choix, aujourdhui, dateFr, R, selecteurChambre, libelleChambre, chambreParId, verifiePeriode, LIBELLE_TYPE };
