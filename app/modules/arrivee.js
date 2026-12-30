// Module « Faire entrer quelqu'un » : nouvelle arrivée, depuis un prospect, un devis ou sans suivi.
import { garde, lienAide, affiche } from "/app/commun.js";
import { page, $, esc, choix, dateFr, R, api, parc, selecteurChambre, libelleChambre, chambreParId, blocPersonne, blocSejour, verifiePeriode, finalisation, quiDansQuelleChambre, nouvelleFiche, repriseEnAttente, personnesDuTitre, CONFIG_DEVIS } from "/app/composants.js";

page(`
  <h1>Faire entrer quelqu'un</h1>
  <p class="sous-titre">Enregistrer une entrée dans une maison. ${lienAide("arrivee")}</p>
  <div class="carte"><h2>Cette personne était-elle déjà suivie ?</h2><div class="choix" id="origine"></div>
    <div id="bloc-recherche" hidden><div class="champ" style="margin-top:14px"><label id="lib-recherche"></label><input id="q" autocomplete="off" placeholder="Nom de famille"><ul class="resultats" id="res" hidden></ul></div></div>
    <div id="repris"></div></div>
  <div class="carte"><h2>Qui entre ?</h2><div class="choix" id="config"></div></div>
  <div class="carte"><h2 id="titre-ch">Chambre</h2><p class="qui-chambre" id="qui-ch1" hidden></p><div id="ch1"></div><div id="ch2-bloc" hidden><p class="qui-chambre" id="qui-ch2"></p><div id="ch2"></div></div></div>
  <div class="carte" id="p1"></div><div class="carte" id="p2" hidden></div>
  <div class="carte" id="sejour"></div>
  <p class="encadre" id="dispo" hidden></p>
  <div id="fin"></div>`);

await garde("arrivee");
await parc();
const etat = { origine: "aucun", config: "1", prospects: [], devis: null, existants: [null, null] };
const P1 = blocPersonne($("p1"), 1), P2 = blocPersonne($("p2"), 2);
const ch1 = await selecteurChambre($("ch1"), { onChange: controle });
let ch2 = null;
const S = blocSejour($("sejour"), { onChange: controle });
const majQui = quiDansQuelleChambre([$("qui-ch1"), $("qui-ch2")], [P1, P2], () => etat.config === "2d");

choix($("config"), [["1", "Une personne"], ["2m", "Un couple dans une même chambre"], ["2d", "Un couple dans deux chambres"]], "1", async (v) => {
  etat.config = v; affiche($("p2"), !(v === "1")); affiche($("ch2-bloc"), !(v !== "2d"));
  $("titre-ch").textContent = v === "2d" ? "Chambres" : "Chambre";
  majQui();
  if (v === "2d" && !ch2) ch2 = await selecteurChambre($("ch2"), { onChange: controle });
  controle();
});
choix($("origine"), [["prospect", "Oui, comme prospect chaud"], ["devis", "Oui, un devis a été fait"], ["aucun", "Non, première arrivée sans suivi"]], "aucun", (v) => {
  if ((etat.devis || etat.prospects.length) && v !== etat.origine) return nouvelleFiche({ origine: v }); // repartir d'une fiche vide
  etat.origine = v; affiche($("bloc-recherche"), !(v === "aucun"));
  $("lib-recherche").textContent = v === "prospect" ? "Rechercher le prospect chaud" : "Rechercher le devis"; $("q").value = ""; affiche($("res"), false);
});
let minuteur;
$("q").addEventListener("input", () => {
  clearTimeout(minuteur); const q = $("q").value.trim();
  if (q.length < 2) { affiche($("res"), false); return; }
  minuteur = setTimeout(async () => {
    const type = etat.origine === "devis" ? "devis" : "prospects";
    const { resultats } = await api(`/api/recherche?type=${type}&q=` + encodeURIComponent(q));
    $("res").innerHTML = resultats.map((r, i) => `<li><button type="button" data-i="${i}">${esc(r.titre)}<small>${esc(r.detail || "")}</small></button></li>`).join("") || '<li style="padding:10px 12px">Aucun résultat</li>';
    affiche($("res"), true);
    $("res").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; affiche($("res"), false); (type === "devis" ? depuisDevis : depuisProspect)(resultats[+b.dataset.i]); };
  }, 250);
});
const decoupe = (titre) => personnesDuTitre(titre)[0];

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
async function choisitConfig(v) {
  if (v === etat.config) return;
  $("config").querySelector(`[data-v="${v}"]`).click();
  for (let i = 0; i < 40 && v === "2d" && !ch2; i++) await attendre(50);
}
async function depuisProspect(p) {
  if (etat.devis || etat.prospects.length) return nouvelleFiche({ origine: "prospect", element: p }); // aucun reste de la reprise précédente
  etat.prospects = [p.id];
  P1.remplit({ ...(p.nom ? { nom: p.nom, prenom: p.prenom } : decoupe(p.titre)), ...(p.niveauDevis ? { niveau: p.niveauDevis } : {}) });
  let msg = `Prospect repris : <b>${esc(p.titre)}</b>. Il passera en « Converti ».`;
  if (p.chambres.length === 1) ch1.fixe(p.chambres[0]);
  if (p.chambres.length > 1) msg += "<br>⚠ Deux chambres étaient visées : choisissez celle de l'arrivée.";
  if (p.typeSejour) S.remplit({ type: p.typeSejour, entree: p.arrivee || undefined, fin: p.sortie || undefined });
  if (p.devis && p.devis[0]) etat.devis = { id: p.devis[0], titre: "devis du prospect" };
  if (p.conjoint) {
    msg += "<br>Ce prospect a un conjoint : choisissez « Un couple » si les deux entrent.";
    etat.prospects.push(p.conjoint);
  }
  $("repris").innerHTML = `<p class="encadre info">${msg}</p>`;
}
/** Devis repris : personnes, configuration, niveaux d'accompagnement, chambres et séjour sont reportés. */
async function depuisDevis(dv) {
  if (etat.devis || etat.prospects.length) return nouvelleFiche({ origine: "devis", element: dv }); // aucun reste du devis précédent
  etat.devis = dv;
  const gens = personnesDuTitre(dv.titre);
  await choisitConfig(CONFIG_DEVIS[dv.configuration] || (gens.length > 1 ? "2m" : "1"));
  P1.remplit({ ...gens[0], niveau: dv.niveau });
  if (gens[1] && etat.config !== "1") P2.remplit({ ...gens[1], niveau: dv.niveau2 || dv.niveau });
  if (dv.chambre) ch1.fixe(dv.chambre.id);
  if (etat.config === "2d" && dv.chambre2 && ch2) ch2.fixe(dv.chambre2.id);
  const notes = [];
  if (dv.typeSejour === "Permanent") S.remplit({ type: "PERMANENT" });
  if (dv.typeSejour === "Court séjour") { S.remplit({ entree: dv.entree || undefined, fin: dv.sortie || undefined }); notes.push("Court séjour : choisissez le type de séjour temporaire."); }
  if (!dv.chambre) notes.push("Chambre non retrouvée : choisissez-la.");
  controle();
  const vieux = dv.cree && (Date.now() - Date.parse(dv.cree)) / 864e5 > 30;
  $("repris").innerHTML = `<p class="encadre info">Devis repris : <b>${esc(dv.titre)}</b> (${esc(dv.detail)}). ${dv.ancien ? "Ancien devis : il sera relié à l'occupation (colonne « Simulation (devis) »), son statut ne change pas." : "Il sera relié à l'occupation et passera en « Accepté »."}${notes.map((n) => "<br>" + esc(n)).join("")}</p>`
    + (vieux ? '<p class="encadre attention">Devis de plus de 30 jours : vérifiez qu\'il est toujours valable.</p>' : "")
    + (["Refusé", "Expiré", "Doublon"].includes(dv.statut) ? `<p class="encadre attention">Devis au statut « ${esc(dv.statut)} ».</p>` : "");
}
function controle() {
  const s = S.lit(), el = $("dispo");
  const v = ch1 && ch1.valeur() ? verifiePeriode(ch1.valeur(), s.entree, R.estCourt(s.type) ? s.fin : null) : null;
  const v2 = etat.config === "2d" && ch2 && ch2.valeur() ? verifiePeriode(ch2.valeur(), s.entree, R.estCourt(s.type) ? s.fin : null) : null;
  const tout = [v, v2].filter(Boolean);
  affiche(el, !(!tout.length));
  if (tout.length) { const ko = tout.find((x) => !x.ok); el.className = "encadre " + (ko ? "erreur" : "ok"); el.textContent = tout.map((x) => x.texte).join(" "); }
}

finalisation($("fin"), "arrivee", () => {
  const s = S.lit(), couple = etat.config !== "1";
  const p1 = P1.lit(), p2 = couple ? P2.lit() : null;
  const c1 = ch1.valeur(), c2 = etat.config === "2d" ? ch2 && ch2.valeur() : c1;
  const v = c1 ? verifiePeriode(c1, s.entree, R.estCourt(s.type) ? s.fin : null) : null;
  const v2 = etat.config === "2d" && c2 ? verifiePeriode(c2, s.entree, R.estCourt(s.type) ? s.fin : null) : null;
  const erreurs = [
    ...(c1 ? [] : ["Choisissez la chambre."]), ...(etat.config === "2d" && !c2 ? ["Choisissez la chambre 2 (personne 2)."] : []),
    ...(etat.config === "2d" && c1 && c1 === c2 ? ["Deux chambres différentes pour un couple dans deux chambres."] : []),
    ...R.controlePersonne(p1), ...(p2 ? R.controlePersonne(p2).map((e) => "Personne 2 : " + e) : []),
    ...(p1.niveau ? [] : ["Niveau d'accompagnement de la personne 1 à choisir."]), ...(p2 && !p2.niveau ? ["Niveau d'accompagnement de la personne 2 à choisir."] : []),
    ...R.controleSejour(s), ...(v && !v.ok ? [v.texte] : []), ...(v2 && !v2.ok ? [v2.texte] : []),
  ];
  const sej = { type: s.type, entree: s.entree, fin: R.estCourt(s.type) ? s.fin : null };
  const personnes = [{ ...p1, chambreId: c1, sejour: sej }, ...(p2 ? [{ ...p2, chambreId: c2, sejour: sej }] : [])];
  const alertes = [
    ...(R.estDate(s.entree) && s.entree < new Date().toISOString().slice(0, 10) ? [`Date d'entrée passée (${dateFr(s.entree)}) : entrée enregistrée après coup. Vérifiez la date avant d'enregistrer.`] : []),
    ...(personnes.some((p) => !p.naissance) ? ["Date de naissance non renseignée : à compléter ensuite dans Notion."] : []),
  ];
  return {
    erreurs, alertes,
    lignes: [["Personne(s)", personnes.map((p) => R.nomFiche(p.nom, p.prenom)).join(" et ")], ...(etat.config === "2d" && p2
        ? [["Chambre 1", R.nomFiche(p1.nom, p1.prenom) + " : " + libelleChambre(chambreParId(c1))], ["Chambre 2", R.nomFiche(p2.nom, p2.prenom) + " : " + (c2 ? libelleChambre(chambreParId(c2)) : "à choisir")]]
        : [["Chambre", libelleChambre(chambreParId(c1))]]),
      ["Type de séjour", s.type], ["Date d'entrée", dateFr(s.entree)], ...(R.estCourt(s.type) ? [["Date de fin", dateFr(s.fin)]] : []),
      ["Niveau d'accompagnement", personnes.map((p) => p.niveau).join(" / ")], ["Origine", { prospect: "Prospect chaud (passera en Converti)", devis: "Devis (passera en Accepté)", aucun: "Première arrivée sans suivi" }[etat.origine]]],
    corps: { personnes, prospectIds: etat.origine === "prospect" ? (couple ? etat.prospects : etat.prospects.slice(0, 1)) : [], devisId: etat.devis && !etat.devis.ancien ? etat.devis.id : null, devisAncienId: etat.devis && etat.devis.ancien ? etat.devis.id : null,
      origine: { prospect: "Prospect chaud, passé en « Converti »", devis: "Devis, passé en « Accepté »", aucun: "Première arrivée sans suivi" }[etat.origine] },
  };
});

// Rechargement demandé pour repartir d'une fiche vide : on rejoue le choix (et la reprise éventuelle).
{
  const suite = repriseEnAttente();
  if (suite && suite.origine) {
    $("origine").querySelector(`[data-v="${suite.origine}"]`).click();
    if (suite.element) await (suite.origine === "devis" ? depuisDevis : depuisProspect)(suite.element);
  }
}
