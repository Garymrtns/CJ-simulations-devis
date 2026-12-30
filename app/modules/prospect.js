// Module « Ajouter un prospect chaud » (création, ou reprise d'une fiche existante).
import { garde, lienAide, affiche } from "/app/commun.js";
import { page, $, esc, choix, aujourdhui, dateFr, R, parc, selecteurChambre, libelleChambre, chambreParId, blocPersonne, finalisation, api, quiDansQuelleChambre, nouvelleFiche, repriseEnAttente, personnesDuTitre, CONFIG_DEVIS, ecartJours } from "/app/composants.js";

const m = page(`
  <h1>Ajouter un prospect chaud</h1>
  <p class="sous-titre">Une famille intéressée par une chambre. ${lienAide("prospect")}</p>
  <div class="carte"><h2>Ce prospect est-il déjà connu ?</h2><div class="choix" id="origine"></div>
    <div id="bloc-recherche" hidden><div class="champ" style="margin-top:14px"><label id="lib-recherche"></label><input id="q" autocomplete="off" placeholder="Nom de famille"><ul class="resultats" id="res" hidden></ul></div></div>
    <p class="encadre info" id="repris" hidden></p></div>
  <div class="carte"><h2>Qui ?</h2><div class="choix" id="config"></div></div>
  <div class="carte" id="p1"></div><div class="carte" id="p2" hidden></div>
  <div class="carte"><h2 id="titre-ch">Chambre visée</h2><p class="qui-chambre" id="qui-ch1" hidden></p><div id="ch1"></div>
    <p><button type="button" class="bouton second" id="ajout-ch2">Ajouter une autre chambre possible</button></p><div id="bloc-ch2" hidden><p class="qui-chambre" id="qui-ch2" hidden></p><div id="ch2"></div><p><button type="button" class="bouton second" id="retire-ch2">Retirer cette chambre</button></p></div>
    <div id="autres"></div></div>
  <div class="carte"><h2>Où en est-on ?</h2>
    <div class="champ"><label>Confiance dans la conversion</label><div class="choix" id="confiance"></div>
      <p class="aide-champ aide-niveaux"><span><b>Très fort</b> : décision prise, arrivée en préparation</span><span><b>Fort</b> : intérêt marqué, évaluation en cours</span></p></div>
    <div class="champ"><label>Type de séjour envisagé</label><select id="type"></select></div>
    <div class="grille-2">
      <div class="champ" id="b-delai"><label>Arrivée</label><select id="delai"></select><p class="aide-champ" id="txt-arrivee"></p></div>
      <div class="champ" id="b-date" hidden><label>Date d'arrivée</label><input type="date" id="arrivee"></div>
      <div class="champ" id="b-duree" hidden><label>Durée envisagée</label><select id="duree"></select>
        <div id="b-jours" hidden style="margin-top:8px"><label for="jours">Durée en jours</label><input type="number" id="jours" min="1" max="365" inputmode="numeric" placeholder="Ex. 45"></div>
        <p class="aide-champ" id="txt-fin"></p></div>
    </div>
    <div class="champ"><label>Commentaire <span style="font-weight:400;color:var(--sourdine)">(facultatif)</span></label><textarea id="commentaire"></textarea></div></div>
  <div id="fin"></div>`);

await garde("prospect");
await parc();
const etat = { origine: "nouveau", config: "1", couple: false, confiance: "", prospect: null, devis: null };
const P1 = blocPersonne($("p1"), 1, { niveau: false, naissance: false, genre: false });
const P2 = blocPersonne($("p2"), 2, { niveau: false, naissance: false, genre: false });
const majQui = quiDansQuelleChambre([$("qui-ch1"), $("qui-ch2")], [P1, P2], () => etat.config === "2d");
const opt = (l, vide) => `<option value="">${vide}</option>` + l.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
$("type").innerHTML = opt(R.TYPES_SEJOUR.map((t) => [t, { PERMANENT: "Permanent", "TEST CJ": "Immersion (TEST CJ)", "TEMPO. CONVERTIBLE": "Temporaire convertible", "TEMPO. FERME": "Temporaire ferme" }[t]]), "Choisir un type de séjour");
$("delai").innerHTML = opt(R.DELAIS.map(([l]) => [l, l]), "Choisir un délai");
$("duree").innerHTML = opt([...R.DUREES.map(([l]) => [l, l]), ["autre", "Autre durée"]], "Choisir une durée");
// Fin estimée : durée type, ou « Autre durée » saisie en jours.
const finEstimee = (arrivee) => {
  if (!R.estDate(arrivee)) return null;
  if ($("duree").value === "autre") { const n = Math.round(Number($("jours").value)); return n > 0 ? R.decale(arrivee, n, 0) : null; }
  return R.finSejour(arrivee, $("duree").value);
};
const ch1 = await selecteurChambre($("ch1"), { onChange: () => autresProspects() });
let ch2 = null;
const ouvreCh2 = async () => { if (!ch2) ch2 = await selecteurChambre($("ch2"), { etiquette: "Chambre", onChange: () => {} }); };
const fermeCh2 = () => { ch2 = null; $("ch2").innerHTML = ""; };
// Une personne ou couple dans une même chambre : une deuxième chambre est une autre possibilité, facultative et retirable.
// Couple dans deux chambres : la deuxième chambre est celle de la personne 2, obligatoire.
const majChambres = async () => {
  const deux = etat.config === "2d";
  $("titre-ch").textContent = deux ? "Chambres visées" : "Chambre visée";
  if (deux) { affiche($("bloc-ch2"), true); affiche($("ajout-ch2"), false); affiche($("retire-ch2"), false); await ouvreCh2(); }
  else { affiche($("retire-ch2"), true); if (!ch2) { affiche($("bloc-ch2"), false); affiche($("ajout-ch2"), true); } }
  majQui();
};
$("ajout-ch2").onclick = async () => { affiche($("bloc-ch2"), true); affiche($("ajout-ch2"), false); await ouvreCh2(); };
$("retire-ch2").onclick = () => { fermeCh2(); affiche($("bloc-ch2"), false); affiche($("ajout-ch2"), true); };

choix($("config"), [["1", "Une personne"], ["2m", "Un couple dans une même chambre"], ["2d", "Un couple dans deux chambres"]], "1", async (v) => {
  const quittaitDeux = etat.config === "2d";
  etat.config = v; etat.couple = v !== "1"; affiche($("p2"), etat.couple);
  if (quittaitDeux && v !== "2d") { fermeCh2(); affiche($("bloc-ch2"), false); } // c'était la chambre de la personne 2
  await majChambres();
});
choix($("confiance"), R.CONFIANCE.map((c) => [c, c]), "", (v) => { etat.confiance = v; });
choix($("origine"), [["liste", "Oui, il est déjà dans la liste"], ["devis", "Un devis a été fait"], ["nouveau", "Non, nouveau contact"]], "nouveau", (v) => {
  if ((etat.devis || etat.prospect) && v !== etat.origine) return nouvelleFiche({ origine: v }); // repartir d'une fiche vide
  etat.origine = v; affiche($("bloc-recherche"), !(v === "nouveau")); $("q").value = ""; affiche($("res"), false);
  $("lib-recherche").textContent = v === "liste" ? "Rechercher le prospect" : "Rechercher le devis";
});
// Un seul champ : il cherche un prospect ou un devis selon la réponse à la première question.
let minuteur;
$("q").addEventListener("input", () => {
  clearTimeout(minuteur);
  const q = $("q").value.trim();
  if (q.length < 2) { affiche($("res"), false); return; }
  minuteur = setTimeout(async () => {
    const type = etat.origine === "devis" ? "devis" : "prospects";
    const { resultats } = await api(`/api/recherche?type=${type}&q=` + encodeURIComponent(q));
    $("res").innerHTML = resultats.map((r, i) => `<li><button type="button" data-i="${i}">${esc(r.titre)}<small>${esc(r.detail || "")}</small></button></li>`).join("") || '<li style="padding:10px 12px">Aucun résultat</li>';
    affiche($("res"), true);
    $("res").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; affiche($("res"), false); (type === "devis" ? repriseDevis : repriseProspect)(resultats[+b.dataset.i]); };
  }, 250);
});

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
async function choisitConfig(v) {
  if (v === etat.config) return;
  $("config").querySelector(`[data-v="${v}"]`).click();
  for (let i = 0; i < 40 && v === "2d" && !ch2; i++) await attendre(50);
}
function repriseProspect(p) {
  if (etat.devis || etat.prospect) return nouvelleFiche({ origine: "liste", element: p }); // aucun reste de la fiche précédente
  etat.prospect = p; etat.devis = null;
  const [nom, ...prenom] = (p.titre || "").split(" ");
  P1.remplit({ nom: p.nom || nom, prenom: p.prenom || prenom.join(" ") });
  if (p.chambres[0]) ch1.fixe(p.chambres[0]);
  if (p.typeSejour) $("type").value = p.typeSejour;
  if (p.delai) $("delai").value = p.delai;
  if (p.arrivee) $("arrivee").value = p.arrivee;
  if (p.duree) $("duree").value = p.duree;
  else if (p.sortie && p.arrivee && R.estCourt(p.typeSejour)) { $("duree").value = "autre"; $("jours").value = ecartJours(p.arrivee, p.sortie); }
  $("commentaire").value = p.commentaire || "";
  if (p.confiance) { etat.confiance = p.confiance; $("confiance").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === p.confiance))); }
  $("repris").innerHTML = `Fiche reprise : <b>${esc(p.titre)}</b>. Modifiez ce qui a changé, seuls les changements seront enregistrés.`; affiche($("repris"), true);
  autresProspects(); maj();
}
/** Devis repris : tout ce que le devis contient est reporté (personnes, configuration, chambres, séjour). */
async function repriseDevis(dv) {
  if (etat.devis || etat.prospect) return nouvelleFiche({ origine: "devis", element: dv }); // aucun reste du devis précédent
  etat.devis = dv;
  const gens = personnesDuTitre(dv.titre);
  await choisitConfig(CONFIG_DEVIS[dv.configuration] || (gens.length > 1 ? "2m" : "1"));
  P1.remplit(gens[0]);
  if (gens[1] && etat.couple) P2.remplit(gens[1]);
  if (dv.chambre) ch1.fixe(dv.chambre.id);
  if (etat.config === "2d" && dv.chambre2 && ch2) ch2.fixe(dv.chambre2.id);
  const notes = [];
  if (dv.typeSejour === "Permanent") $("type").value = "PERMANENT";
  if (dv.typeSejour === "Court séjour") {
    notes.push("Court séjour : choisissez le type de séjour temporaire.");
    if (dv.entree) { $("delai").value = "Date précise"; $("arrivee").value = dv.entree; }
    if (dv.entree && dv.sortie) { $("duree").value = "autre"; $("jours").value = ecartJours(dv.entree, dv.sortie); }
  }
  if (!dv.chambre) notes.push("Chambre non retrouvée : choisissez-la.");
  autresProspects(); maj();
  const vieux = dv.cree && (Date.now() - Date.parse(dv.cree)) / 864e5 > 30;
  $("repris").innerHTML = `Devis repris : <b>${esc(dv.titre)}</b> (${esc(dv.detail)}).`
    + (dv.ancien ? "<br>Ancien devis : la fiche est pré-remplie, mais il ne peut pas être relié au prospect. Faites un nouveau devis si besoin." : "")
    + (vieux ? "<br>⚠ Devis de plus de 30 jours : vérifiez qu'il est toujours d'actualité." : "")
    + (["Refusé", "Expiré", "Doublon"].includes(dv.statut) ? "<br>⚠ Devis au statut « " + esc(dv.statut) + " »." : "")
    + notes.map((n) => "<br>" + esc(n)).join("");
  affiche($("repris"), true);
}
async function autresProspects() {
  const c = chambreParId(ch1.valeur());
  $("autres").innerHTML = "";
  if (!c) return;
  // Les prospects déjà positionnés sur la chambre sont signalés, avec une décision à prendre.
  const autres = (c.prospects || []).filter((p) => !etat.prospect || p.id !== etat.prospect.id);
  $("autres").innerHTML = autres.map((p) => `<div class="encadre attention">${esc(p.titre)} est déjà noté sur cette chambre.
    <select data-autre="${esc(p.id)}" style="margin-top:8px"><option value="Le garder">Le garder aussi</option><option value="À recycler">Le passer en À recycler</option><option value="Abandonné">Le passer en Abandonné</option></select></div>`).join("");
}
function maj() {
  const t = $("type").value, court = R.estCourt(t);
  affiche($("b-duree"), !(!court));
  affiche($("b-date"), !($("delai").value !== "Date précise"));
  affiche($("b-jours"), court && $("duree").value === "autre");
  const a = $("delai").value === "Date précise" ? $("arrivee").value : R.arriveeAuPlusTard(aujourdhui(), $("delai").value);
  $("txt-arrivee").textContent = a ? "Soit une arrivée au plus tard le " + dateFr(a) + "." : "";
  const fin = court ? finEstimee(a) : null;
  $("txt-fin").textContent = fin ? "Fin estimée le " + dateFr(fin) + "." : "";
}
m.addEventListener("change", maj); m.addEventListener("input", maj);

finalisation($("fin"), "prospect", () => {
  const p1 = P1.lit(), p2 = etat.couple ? P2.lit() : null;
  const personnes = [etat.prospect ? { prospectId: etat.prospect.id, titre: etat.prospect.titre } : p1, ...(p2 ? [p2] : [])];
  const chambres = [ch1.valeur(), ch2 && ch2.valeur()].filter(Boolean);
  const delai = $("delai").value, arrivee = delai === "Date précise" ? $("arrivee").value : R.arriveeAuPlusTard(aujourdhui(), delai);
  const erreurs = [
    ...(etat.prospect ? [] : R.controlePersonne(p1)), ...(p2 ? R.controlePersonne(p2).map((e) => "Personne 2 : " + e) : []),
    ...(chambres.length ? [] : ["Choisissez au moins une chambre visée."]),
    ...(etat.config === "2d" && !(ch2 && ch2.valeur()) ? ["Choisissez la chambre 2 (personne 2)."] : []),
    ...(etat.config === "2d" && chambres.length === 2 && chambres[0] === chambres[1] ? ["Deux chambres différentes pour un couple dans deux chambres."] : []), ...(etat.confiance ? [] : ["Confiance à choisir."]),
    ...($("type").value ? [] : ["Type de séjour envisagé à choisir."]), ...(delai ? [] : ["Délai d'arrivée à choisir."]),
    ...(delai === "Date précise" && !R.estDate(arrivee) ? ["Date d'arrivée à saisir."] : []),
    ...(R.estDate(arrivee) && arrivee < aujourdhui() ? ["La date d'arrivée est déjà passée."] : []),
    ...(R.estCourt($("type").value) && !$("duree").value ? ["Durée envisagée à choisir."] : []),
    ...(R.estCourt($("type").value) && $("duree").value === "autre" && !(Number($("jours").value) >= 1) ? ["Autre durée : nombre de jours à saisir."] : []),
  ];
  const noms = personnes.map((p) => p.titre || R.nomFiche(p.nom, p.prenom));
  return {
    erreurs,
    lignes: [["Personnes", noms.join(" et ")], ...(etat.config === "2d"
        ? chambres.map((id, i) => ["Chambre " + (i + 1), (noms[i] || "Personne " + (i + 1)) + " : " + libelleChambre(chambreParId(id))])
        : [["Chambres visées", chambres.map((id) => libelleChambre(chambreParId(id))).join(" ou ")]]),
      ["Confiance", etat.confiance], ["Type de séjour envisagé", $("type").value], ["Arrivée au plus tard", dateFr(arrivee)],
      ...(R.estCourt($("type").value) ? [["Durée", $("duree").value === "autre" ? Math.round(Number($("jours").value)) + " jours" : $("duree").value], ["Fin estimée", dateFr(finEstimee(arrivee))]] : []), ...(etat.devis ? [["Devis relié", etat.devis.titre]] : [])],
    corps: { personnes, chambres, deuxChambres: etat.config === "2d", confiance: etat.confiance, typeSejour: $("type").value, delai, arrivee, duree: $("duree").value && $("duree").value !== "autre" ? $("duree").value : null,
      sortie: R.estCourt($("type").value) && $("duree").value === "autre" ? finEstimee(arrivee) : null,
      commentaire: $("commentaire").value, devisId: etat.devis && !etat.devis.ancien ? etat.devis.id : null, devisTitre: etat.devis ? etat.devis.titre : null,
      dejaSuivi: etat.origine !== "nouveau", autresProspects: Object.fromEntries([...document.querySelectorAll("[data-autre]")].map((x) => [x.dataset.autre, x.value])) },
  };
});

// Rechargement demandé pour repartir d'une fiche vide : on rejoue le choix (et la reprise éventuelle).
{
  const suite = repriseEnAttente();
  if (suite && suite.origine) {
    $("origine").querySelector(`[data-v="${suite.origine}"]`).click();
    if (suite.element) await (suite.origine === "devis" ? repriseDevis : repriseProspect)(suite.element);
  }
}
