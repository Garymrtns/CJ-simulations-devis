// L'Application · Chez Jeannette — fonctions communes aux modules (hors Devis).
// Chargé en module ES : import { garde, api, ... } from "/app/commun.js".

export const $ = (id) => document.getElementById(id);
/* ------------------------------------------------- guide (page COMMERCIAL) */
export const GUIDE = "https://www.notion.so/44570343bf388186893fc661f344bbe6";
export const AIDE = {
  devis: "https://www.notion.so/44570343bf38819a897adac1ac1d6507",
  prospect: "https://www.notion.so/44570343bf38814a9c60d876b187b0a6",
  arrivee: "https://www.notion.so/44570343bf3881e2b09adb8410059381",
  "modifier-arrivee": "https://www.notion.so/44570343bf38817eba02f90f2cd428de",
  transfert: "https://www.notion.so/44570343bf38811b93ecfd1407c9ad6a",
  sejour: "https://www.notion.so/44570343bf3881c08b21cbb1e90ae54f",
  depart: "https://www.notion.so/44570343bf38816fab34c00410c2ee4c",
  annulation: "https://www.notion.so/44570343bf3881fabc53eed60304adeb",
};
export const lienAide = (module) => `<a class="lien-aide" href="${AIDE[module] || GUIDE}" target="_blank" rel="noopener">Aide</a>`;

export const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/* ------------------------------------------------------------ session */
/**
 * Vérifie la connexion et le droit au module, puis dessine la barre.
 * Redirige vers la connexion si besoin. Renvoie l'utilisateur connecté.
 */
export async function garde(moduleId) {
  let moi;
  try {
    const r = await fetch("/api/auth/moi", { cache: "no-store" });
    moi = await r.json();
  } catch {
    document.body.innerHTML = '<main><div class="encadre erreur">Pas de réseau : L\'Application a besoin d\'Internet pour enregistrer dans Notion.</div></main>';
    throw new Error("hors réseau");
  }
  if (moi.mode !== "m365") { location.href = "/devis.html"; throw new Error("mode mot de passe"); }
  if (!moi.connecte) { location.href = "/connexion.html?retour=" + encodeURIComponent(location.pathname); throw new Error("non connecté"); }
  if (moduleId && !moi.modules.some((m) => m.id === moduleId)) { location.href = "/"; throw new Error("module fermé"); }
  barre(moi, moduleId);
  return moi;
}

/** Bouton « Menu » (téléphone) : ouvre et ferme le panneau de liens. */
export function activeMenu(h) {
  const b = h.querySelector(".menu-bouton");
  if (!b) return;
  b.addEventListener("click", () => { const o = h.classList.toggle("ouvert"); b.setAttribute("aria-expanded", String(o)); });
  document.addEventListener("click", (e) => { if (!h.contains(e.target)) { h.classList.remove("ouvert"); b.setAttribute("aria-expanded", "false"); } });
}

export function barre(moi, moduleId) {
  const h = document.createElement("header");
  h.className = "barre";
  const prenom = (moi.nom || "").trim().split(/\s+/)[0] || "";
  const module = moi.modules.find((m) => m.id === moduleId);
  h.innerHTML = `<div class="barre-in">
    <a href="/" aria-label="Accueil"><img class="logo-cj" src="/logo-cj.png" alt="Chez Jeannette"></a>
    <button type="button" class="menu-bouton" aria-expanded="false" aria-controls="menu-principal"><span class="barres" aria-hidden="true"></span>Menu</button>
    <nav id="menu-principal" aria-label="Navigation">${moduleId || location.pathname !== "/" ? '<a href="/">Accueil</a>' : ""}${moi.admin && location.pathname !== "/admin.html" ? '<a href="/admin.html">Administration</a>' : ""}<a href="/api/auth/sortie">Se déconnecter</a></nav>
    <p class="salut">Bonjour<b>${esc(prenom)} !</b></p></div>`;
  document.body.prepend(h);
  activeMenu(h);
  if (module && module.enTest) {
    const t = document.querySelector("h1");
    if (t) t.insertAdjacentHTML("beforeend", ' <span class="pastille-test">EN TEST</span>');
  }
}

/* ------------------------------------------------------------ serveur */
export async function api(chemin, corps) {
  const r = await fetch(chemin, corps === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps),
  });
  if (r.status === 401) { location.href = "/connexion.html?retour=" + encodeURIComponent(location.pathname); throw new Error("Connexion expirée"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.erreur || "Erreur " + r.status); e.details = j; throw e; }
  return j;
}

/* -------------------------------------------------------------- dates */
export const aujourdhui = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export function ajouteJours(iso, n) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function ajouteMois(iso, n) { const d = new Date(iso + "T12:00:00Z"); const j = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(Math.min(j, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString().slice(0, 10); }
export const dateFr = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

/* ------------------------------------------------------------- libellés */
export const TYPES_SEJOUR = [
  ["PERMANENT", "Permanent"], ["TEST CJ", "Immersion (TEST CJ)"],
  ["TEMPO. CONVERTIBLE", "Temporaire convertible (TEMPO. CONVERTIBLE)"], ["TEMPO. FERME", "Temporaire ferme (TEMPO. FERME)"],
];
export const libelleType = (code) => (TYPES_SEJOUR.find(([c]) => c === code) || [code, code || "—"])[1];
export const estCourt = (code) => code && code !== "PERMANENT";
export const NIVEAUX = ["AIDE 1", "AIDE 2", "AIDE 3"];

/* --------------------------------------------------------- composants */
/** Boutons de choix exclusifs. onChange(valeur). */
/** Affiche ou masque un bloc. Double mécanisme (attribut hidden + style) pour tous les navigateurs mobiles. */
export function affiche(el, oui) {
  if (!el) return;
  el.hidden = !oui;
  el.style.display = oui ? "" : "none";
}

export function choix(conteneur, options, valeur, onChange) {
  conteneur.innerHTML = options.map(([v, l]) => `<button type="button" data-v="${esc(v)}" aria-pressed="${v === valeur}">${esc(l)}</button>`).join("");
  conteneur.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    conteneur.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    onChange(b.dataset.v);
  };
}

/** Champ de recherche relié à /api/recherche. onPick(élément). */
export function recherche(input, liste, type, onPick, filtre = {}, messageVide = "Aucun résultat") {
  let minuteur, n = 0;
  input.addEventListener("input", () => {
    clearTimeout(minuteur);
    const q = input.value.trim();
    if (q.length < 2) { liste.hidden = true; return; }
    minuteur = setTimeout(async () => {
      const ticket = ++n;
      try {
        const { resultats } = await api("/api/recherche?" + new URLSearchParams({ type, q, ...filtre }));
        if (ticket !== n) return;
        liste.innerHTML = resultats.length
          ? resultats.map((r, i) => `<li><button type="button" data-i="${i}">${esc(r.titre)}<small>${esc(r.detail || "")}</small></button></li>`).join("")
          : `<li style="padding:10px 12px;color:var(--sourdine)">${esc(messageVide)}</li>`;
        liste.hidden = false;
        liste.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; liste.hidden = true; onPick(resultats[+b.dataset.i]); };
      } catch (e) { liste.innerHTML = `<li style="padding:10px 12px" class="encadre erreur">${esc(e.message)}</li>`; liste.hidden = false; }
    }, 250);
  });
}

/** Tableau récapitulatif. lignes : [libellé, valeur] ou [libellé, avant, après]. */
export function recap(lignes) {
  // Avant → après seulement pour ce qui change ; une valeur inchangée s'affiche seule (« — », vide et « Aucune » valent la même chose).
  const vide = (v) => v == null || v === "" || v === "—" || v === "Aucune";
  const pareil = (a, b) => (vide(a) && vide(b)) || a === b;
  return `<table class="recap">${lignes.map((l) => l.length === 3 && !pareil(l[1], l[2])
    ? `<tr><th>${esc(l[0])}</th><td>${esc(l[1] ?? "—")} → </td><td class="change">${esc(l[2] ?? "—")}</td></tr>`
    : `<tr><th>${esc(l[0])}</th><td colspan="2">${esc((l.length === 3 ? l[2] : l[1]) ?? "—")}${l.length === 3 ? ' <span style="color:var(--sourdine)">(inchangé)</span>' : ""}</td></tr>`).join("")}</table>`;
}

export function message(el, type, texte, lien) {
  el.className = "encadre " + type;
  el.innerHTML = esc(texte) + (lien ? ` <a href="${esc(lien)}" target="_blank" rel="noopener">Ouvrir dans Notion</a>` : "");
  el.hidden = false;
  el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ------------------------------------------- erreurs non affichées ailleurs */
// Une recherche ou un chargement qui échoue ne doit jamais laisser un écran à moitié rempli sans explication.
function bandeauErreur(texte) {
  let b = document.getElementById("erreur-globale");
  if (!b) {
    b = document.createElement("div");
    b.id = "erreur-globale"; b.className = "encadre erreur"; b.setAttribute("role", "alert");
    b.style.cssText = "position:sticky;top:0;z-index:50;margin:0 0 12px";
    (document.querySelector("main") || document.body).prepend(b);
  }
  b.textContent = texte;
}
window.addEventListener("unhandledrejection", (e) => {
  const m = (e.reason && e.reason.message) || String(e.reason || "Erreur inconnue");
  if (m === "Connexion expirée") return;
  bandeauErreur("Problème de chargement : " + m);
});

/* --------------------------------------------- retour à l'accueil, sans perdre une saisie par mégarde */
// Une saisie commencée et pas encore enregistrée déclenche une confirmation avant de quitter la page.
window.__saisieEnCours = false;
document.addEventListener("input", (e) => { if (e.target.closest && e.target.closest("main") && !e.target.closest(".resultats")) window.__saisieEnCours = true; });
export function saisieEnregistree() { window.__saisieEnCours = false; }
function quitterSansEnregistrer() {
  return !window.__saisieEnCours || window.__sortieVoulue || confirm("Quitter sans enregistrer ? Ce qui a été saisi sera perdu.");
}
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a[href]");
  if (!a || a.target === "_blank" || a.href.startsWith("javascript")) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || u.pathname === location.pathname) return;
  if (!quitterSansEnregistrer()) e.preventDefault(); else window.__sortieVoulue = true;
}, true);
window.addEventListener("beforeunload", (e) => { if (window.__saisieEnCours && !window.__sortieVoulue) { e.preventDefault(); e.returnValue = ""; } });
