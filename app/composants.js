// Composants partagés des modules de saisie : chambres, personnes, séjour, vérification.
import { $, esc, api, choix, aujourdhui, dateFr, recap, message, affiche } from "/app/commun.js";
import * as R from "/app/regles.js";

export const LIBELLE_TYPE = { PERMANENT: "Permanent", "TEST CJ": "Immersion (TEST CJ)", "TEMPO. CONVERTIBLE": "Temporaire convertible (TEMPO. CONVERTIBLE)", "TEMPO. FERME": "Temporaire ferme (TEMPO. FERME)" };
export const optionsTypes = () => R.TYPES_SEJOUR.map((t) => [t, LIBELLE_TYPE[t]]);
const opt = (liste, v, vide = "Choisir") => `<option value="">${vide}</option>` + liste.map(([val, lib]) => `<option value="${esc(val)}"${val === v ? " selected" : ""}>${esc(lib)}</option>`).join("");

/* ------------------------------------------------------------- chambres */
let PARC = null, AUJ = aujourdhui();
export async function parc() {
  if (!PARC) { const r = await api("/api/recherche?type=chambres"); PARC = r.resultats; AUJ = r.aujourdhui || AUJ; }
  return PARC;
}
export const chambreParId = (id) => (PARC || []).find((c) => c.id === id);
export const libelleChambre = (c) => (c ? `${c.maison}, ${c.numero} (${c.ident})` : "—");

/** Choix maison puis chambre, avec la disponibilité affichée. Renvoie { valeur(), fixe(id) }. */
export async function selecteurChambre(el, { onChange = () => {}, exclure = null, etiquette = "Chambre", maison = null, ignorer = null } = {}) {
  const liste = await parc();
  const maisons = [...new Set(liste.map((c) => c.maison))];
  el.innerHTML = `<div class="grille-2"><div class="champ"><label>Maison</label><select data-r="maison">${opt(maisons.map((m) => [m, m]), "")}</select></div>
    <div class="champ"><label>${esc(etiquette)}</label><select data-r="chambre" disabled><option value="">Choisir d'abord la maison</option></select></div></div>
    <p class="encadre info" data-r="dispo" hidden></p>`;
  const sm = el.querySelector('[data-r="maison"]'), sc = el.querySelector('[data-r="chambre"]'), info = el.querySelector('[data-r="dispo"]');
  // ignorer : le séjour qu'on est en train de modifier ne doit pas rendre sa propre chambre « réservée ».
  const occs = (c) => (ignorer ? c.occupations.filter((o) => o.id !== ignorer) : c.occupations);
  const dispo = (c) => (ignorer && c.occupations.some((o) => o.id === ignorer) ? R.resumeDispo(occs(c), AUJ) : c.dispo);
  const remplit = () => {
    const ch = liste.filter((c) => c.maison === sm.value && c.id !== exclure);
    sc.innerHTML = opt(ch.map((c) => [c.id, `${c.numero} — ${dispo(c)}`]), "", "Choisir la chambre");
    sc.disabled = !sm.value;
  };
  const montre = () => {
    const c = chambreParId(sc.value);
    affiche(info, !!c);
    if (c) info.innerHTML = `<b>Disponibilité de ${esc(c.numero)}</b> : ${esc(dispo(c))}.` + (occs(c).length ? "<br>" + occs(c).map((o) => `Séjour ${esc(o.numero || "")} du ${dateFr(o.entree)}${o.sortie ? " au " + dateFr(o.sortie) : ", sans date de fin"}`).join("<br>") : "");
    onChange(c || null);
  };
  sm.onchange = () => { remplit(); montre(); };
  sc.onchange = montre;
  if (maison && maisons.includes(maison)) { sm.value = maison; remplit(); }
  return {
    valeur: () => sc.value || null,
    fixe(id) { const c = chambreParId(id); if (!c) return; sm.value = c.maison; remplit(); sc.value = id; montre(); },
  };
}

/** Contrôle immédiat d'une période sur une chambre, avec la même règle que le serveur. */
export function verifiePeriode(chambreId, entree, sortie, exclure = []) {
  const c = chambreParId(chambreId);
  if (!c || !R.estDate(entree)) return null;
  const d = R.disponibilite(c.occupations, { entree, sortie: sortie || null }, { exclure });
  if (d.libre) return { ok: true, texte: `✓ ${c.numero} est libre ${sortie ? "du " + dateFr(entree) + " au " + dateFr(sortie) : "à partir du " + dateFr(entree) + ", sans date de fin (séjour permanent)"}.` };
  const x = d.conflits[0];
  return { ok: false, texte: `${c.numero} est réservée du ${dateFr(x.entree)}${x.sortie ? " au " + dateFr(x.sortie) : " sans date de fin"} (séjour ${x.numero || ""}). Choisissez d'autres dates ou une autre chambre.` };
}

/* -------------------------------------------------------------- personnes */
/** Bloc identité d'une personne. options.existant : recherche d'une fiche senior. */
export function blocPersonne(el, n, { niveau = true, naissance = true, genre = true } = {}) {
  el.innerHTML = `<h2>Personne ${n}</h2>
    <div class="grille-2">
      <div class="champ"><label>Nom</label><input data-r="nom" autocomplete="off" autocapitalize="characters"></div>
      <div class="champ"><label>Prénom</label><input data-r="prenom" autocomplete="off"></div>
      ${genre ? `<div class="champ"><label>Civilité</label><select data-r="genre">${opt([["Féminin", "Madame"], ["Masculin", "Monsieur"]], "")}</select></div>` : ""}
      ${naissance ? `<div class="champ"><label>Date de naissance <span style="font-weight:400;color:var(--sourdine)">(facultative)</span></label><input type="date" data-r="naissance"></div>` : ""}
      ${niveau ? `<div class="champ"><label>Niveau d'accompagnement</label><div class="choix" data-r="niveau"></div></div>` : ""}
    </div>`;
  let niv = "";
  if (niveau) choix(el.querySelector('[data-r="niveau"]'), R.NIVEAUX.map((x) => [x, x.replace("AIDE", "Aide")]), "", (v) => { niv = v; });
  const q = (k) => el.querySelector(`[data-r="${k}"]`);
  return {
    lit: () => ({ nom: q("nom").value.trim(), prenom: q("prenom").value.trim(), genre: genre ? q("genre").value || null : null, naissance: naissance ? q("naissance").value || null : null, niveau: niveau ? niv || null : null }),
    remplit(p) {
      if (p.nom != null) q("nom").value = p.nom; if (p.prenom != null) q("prenom").value = p.prenom;
      if (p.niveau && niveau) { niv = p.niveau; el.querySelectorAll('[data-r="niveau"] button').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === p.niveau))); }
    },
  };
}

/* --------------------------------------------------------------- séjour */
/** Type de séjour, date d'entrée, fin (durée type ou date). */
export function blocSejour(el, { onChange = () => {}, titre = "Séjour" } = {}) {
  el.innerHTML = `<h2>${esc(titre)}</h2>
    <div class="champ"><label>Type de séjour</label><select data-r="type">${opt(optionsTypes(), "", "Choisir un type de séjour")}</select></div>
    <div class="grille-2">
      <div class="champ"><label>Date d'entrée</label><input type="date" data-r="entree" value="${aujourdhui()}"></div>
      <div class="champ" data-r="bloc-fin" hidden><label>Durée</label><select data-r="duree">${opt(R.DUREES.map(([l]) => [l, l]).concat([["date", "Jusqu'à une date précise"]]), "", "Choisir une durée")}</select></div>
      <div class="champ" data-r="bloc-date" hidden><label>Date de fin</label><input type="date" data-r="fin"></div>
    </div>`;
  const q = (k) => el.querySelector(`[data-r="${k}"]`);
  const maj = () => {
    const court = R.estCourt(q("type").value);
    affiche(q("bloc-fin"), !(!court));
    affiche(q("bloc-date"), !(!court || q("duree").value !== "date"));
    if (court && q("duree").value && q("duree").value !== "date") q("fin").value = R.finSejour(q("entree").value, q("duree").value) || "";
    onChange(lit());
  };
  const lit = () => { const type = q("type").value; return { type, entree: q("entree").value, fin: R.estCourt(type) ? q("fin").value || null : null, duree: q("duree").value || null }; };
  el.addEventListener("change", maj); el.addEventListener("input", maj);
  return { lit, remplit(s) { if (s.type) q("type").value = s.type; if (s.entree) q("entree").value = s.entree; if (s.fin) { q("duree").value = "date"; q("fin").value = s.fin; } maj(); } };
}

/* --------------------------------------------------------- vérification */
/**
 * Bouton « Vérifier » puis « Enregistrer » : erreurs bloquantes, récapitulatif, envoi.
 * prepare() renvoie { erreurs: [], lignes: [[libellé, valeur]...], corps } ; module : id du parcours.
 */
export function finalisation(el, module, prepare) {
  el.innerHTML = `<div class="carte"><h2>Vérification</h2><div data-r="recap"><p class="encadre info">Vérifiez la saisie avant d'enregistrer.</p></div>
    <div class="encadre" data-r="msg" hidden></div>
    <div class="actions"><button type="button" class="bouton second" data-r="verifier">Vérifier</button><button type="button" class="bouton" data-r="enregistrer" disabled>Enregistrer dans Notion</button></div></div>`;
  const q = (k) => el.querySelector(`[data-r="${k}"]`);
  let corps = null;
  q("verifier").onclick = () => {
    affiche(q("msg"), false);
    const p = prepare();
    if (p.erreurs.length) { corps = null; q("enregistrer").disabled = true; q("recap").innerHTML = `<div class="encadre erreur">${p.erreurs.map(esc).join("<br>")}</div>`; return; }
    corps = p.corps;
    q("recap").innerHTML = recap(p.lignes) + (p.alertes || []).map((a) => `<p class="encadre attention">${esc(a)}</p>`).join("");
    q("enregistrer").disabled = false;
  };
  q("enregistrer").onclick = async () => {
    if (!corps) return;
    q("enregistrer").disabled = true; q("enregistrer").textContent = "Enregistrement…";
    try {
      const r = await api("/api/saisie/" + module, corps);
      window.__saisieEnCours = false;
      el.querySelector(".carte").innerHTML = `<h2>Enregistré</h2><p class="encadre ok">✓ ${esc(r.titre)}</p>
        <p>${(r.liens || []).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.libelle)}</a>`).join(" · ")}</p>
        <p style="font-size:13px;color:var(--sourdine)">${r.notifCodir && r.notifCodir.sansEmail ? "" : r.notifCodir && r.notifCodir.envoye ? "E-mail d'information envoyé au CODIR." : "E-mail CODIR non parti : noté dans le journal."}</p>
        <div class="actions"><a class="bouton second" href="/">Retour à l'accueil</a><a class="bouton" href="${location.pathname}">Nouvelle saisie</a></div>`;
    } catch (e) {
      message(q("msg"), "erreur", e.message);
      q("enregistrer").disabled = false; q("enregistrer").textContent = "Enregistrer dans Notion";
    }
  };
  // Toute modification oblige à revérifier.
  document.addEventListener("input", (e) => { if (!el.contains(e.target)) { corps = null; if (q("enregistrer")) q("enregistrer").disabled = true; } }, true);
  document.addEventListener("click", (e) => { if (!el.contains(e.target) && e.target.closest(".choix, main button")) { corps = null; if (q("enregistrer")) q("enregistrer").disabled = true; } }, true);
}

/** Recherche d'une occupation (séjour) + conjoint éventuel. */
export function chercheOccupation(input, liste, quand, onPick) {
  import("/app/commun.js").then(({ recherche }) => recherche(input, liste, "occupations", async (o) => {
    let conjoint = null;
    if (o.senior && o.senior.conjoint) {
      const { resultats } = await api("/api/recherche?type=occupations-senior&id=" + encodeURIComponent(o.senior.conjoint));
      conjoint = resultats.find((x) => x.chambres[0] === o.chambres[0]) || resultats[0] || null;
    }
    onPick(o, conjoint);
  }, { quand }, {
    "en-cours": "Aucun colocataire installé à ce nom. Pour une arrivée encore à venir, utilisez « Modifier une arrivée prévue ».",
    prevues: "Aucune arrivée prévue à ce nom. Pour un colocataire déjà installé, utilisez Départ, Transfert ou Modifier un séjour.",
    actives: "Aucun séjour en cours ou à venir à ce nom.",
  }[quand] || "Aucun résultat"));
}

/** Page de module. Le retour à l'accueil se fait par le logo (confirmation si une saisie n'est pas enregistrée). */
export const page = (html) => { const m = document.createElement("main"); m.innerHTML = html; document.body.append(m); return m; };
export { R, $, esc, api, choix, aujourdhui, dateFr, recap, message };

/**
 * Couple dans deux chambres : au-dessus de chaque choix de chambre, qui y va (« Chambre 1 · NOM Prénom »).
 * cibles : éléments où écrire ; blocs : blocs personne (lit()) ; actif : () => booléen. Renvoie la fonction de mise à jour.
 */
export function quiDansQuelleChambre(cibles, blocs, actif) {
  const maj = () => cibles.forEach((el, i) => {
    const on = actif();
    affiche(el, on);
    if (!on) return;
    const p = blocs[i] ? blocs[i].lit() : {};
    const nom = [String(p.nom || "").trim().toUpperCase(), String(p.prenom || "").trim()].filter(Boolean).join(" ");
    el.innerHTML = `<b>Chambre ${i + 1}</b> · ${esc(nom || "Personne " + (i + 1))}`;
  });
  document.addEventListener("input", maj);
  maj();
  return maj;
}

/* ------------------------------------------------ reprise d'un devis ou d'un prospect, remise à zéro */
const CLE_REPRISE = "cj-reprise";
/**
 * Repartir d'un formulaire vide : la page est rechargée (aucun reste du devis ou du prospect chargé avant).
 * « suite » (facultatif) est rejouée après le rechargement : { origine, element } pour reprendre un autre devis.
 */
export function nouvelleFiche(suite) {
  try { if (suite) sessionStorage.setItem(CLE_REPRISE, JSON.stringify(suite)); else sessionStorage.removeItem(CLE_REPRISE); } catch {}
  window.__sortieVoulue = true;
  location.reload();
}
/** Après rechargement : la reprise demandée, s'il y en a une (lue une seule fois). */
export function repriseEnAttente() {
  try { const v = sessionStorage.getItem(CLE_REPRISE); sessionStorage.removeItem(CLE_REPRISE); return v ? JSON.parse(v) : null; } catch { return null; }
}
/** Nom et prénom de chaque personne d'un titre de devis (« DURAND Luc et DURAND Eva »). */
export function personnesDuTitre(titre) {
  // Le NOM est écrit en majuscules (« DE LA TOUR Marie-Claire ») : les mots en majuscules en tête forment le nom, le reste le prénom.
  const maj = (m) => /\p{L}/u.test(m) && m === m.toLocaleUpperCase("fr-FR");
  return String(titre || "").split(/\s+et\s+/i).map((t) => {
    const mots = t.trim().split(/\s+/).filter(Boolean);
    let n = 0; while (n < mots.length && maj(mots[n])) n++;
    if (n === 0 || n === mots.length) n = Math.min(1, mots.length);
    return { nom: mots.slice(0, n).join(" "), prenom: mots.slice(n).join(" ") };
  });
}
/** Configuration d'un devis → valeur des boutons « Qui ? ». */
export const CONFIG_DEVIS = { "Une personne": "1", "Un couple dans une même chambre": "2m", "Un couple dans deux chambres": "2d" };
/** Nombre de jours entre deux dates ISO. */
export const ecartJours = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
