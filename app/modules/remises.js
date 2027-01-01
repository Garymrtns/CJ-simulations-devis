// Module « Remises du mois » : lignes calculées, contrôle, validation, report dans XIMI, présence du mois.
import { garde, lienAide, affiche, api } from "/app/commun.js";
import { page, $, esc, aujourdhui, dateFr, message } from "/app/composants.js";
import * as A from "/app/remises.js";

page(`<h1>Remises du mois</h1><p class="sous-titre">Contrôlez chaque remise, puis reportez-la dans XIMI. ${lienAide("remises")}</p>
  <div class="carte"><div class="grille-2"><div class="champ"><label for="mois">Mois facturé</label><select id="mois"></select></div>
    <div class="champ"><label for="maison">Maison</label><select id="maison"></select></div></div><p class="aide-champ" id="resume" style="margin:0"></p></div>
  <div class="encadre" id="msg" hidden></div><div id="alertes"></div><div id="lignes"></div>
  <div class="carte"><h2 id="t-presence">Jours de présence</h2><div style="overflow-x:auto"><table class="recap presence" id="presence"></table></div>
    <div class="actions"><span></span><button type="button" class="bouton second" id="csv">Télécharger pour Excel</button></div></div>`);
document.head.insertAdjacentHTML("beforeend", `<style>.remise{display:grid;grid-template-columns:1fr auto;gap:4px 16px;align-items:start}.remise h3{margin:0;font-size:16px}.remise .total{font-size:22px;font-weight:700;white-space:nowrap;text-align:right}
.remise ul{margin:8px 0;padding-left:18px;font-size:14px;color:var(--texte2)}.puce{display:inline-block;font-size:12px;font-weight:600;padding:2px 10px;border-radius:999px;background:var(--plan);color:var(--texte2);margin-right:6px}
.puce.attention{background:var(--modif-fond);color:var(--modif-texte)}.puce.ok{background:var(--ok-fond);color:var(--ok-texte)}.presence th{width:auto}.presence td.n,.presence th.n{text-align:right;font-variant-numeric:tabular-nums}
.corriger summary{cursor:pointer;font-size:14px;color:var(--indigo);margin:6px 0}</style>`);
await garde("remises");

let D = null, tour = 0;
const courant = aujourdhui().slice(0, 7);
$("mois").innerHTML = [1, 0, -1, -2, -3].map((n) => A.decaleMois(courant, n)).map((m) => `<option value="${m}"${m === courant ? " selected" : ""}>${A.libelleMois(m)}</option>`).join("");
$("mois").onchange = () => charge();
$("maison").onchange = dessine;
const somme = (l) => l.remiseCourses + l.remiseServices;
const montant = (n) => A.euros(-n || 0); // XIMI attend une remise en négatif
const vide = (l) => l.statut === "À valider" && !l.jc && !l.js;
const visibles = (t) => t.filter((x) => !$("maison").value || x.maison === $("maison").value);

async function charge() {
  const t = ++tour, mois = $("mois").value;
  window.__saisieEnCours = false;
  $("lignes").innerHTML = '<p class="encadre info">Calcul en cours…</p>';
  try {
    const d = await api("/api/remises?mois=" + mois);
    if (t !== tour) return;
    D = d;
    const avant = $("maison").value, maisons = [...new Set([...D.presences, ...D.lignes].map((x) => x.maison))].sort((a, b) => a.localeCompare(b, "fr"));
    $("maison").innerHTML = '<option value="">Toutes les maisons</option>' + maisons.map((m) => `<option${m === avant ? " selected" : ""}>${esc(m)}</option>`).join("");
    dessine();
    // Les lignes « À valider » sont recopiées dans Notion, sans attendre.
    if (modifiable()) api("/api/remises", { action: "preparer", mois }).catch((e) => message($("msg"), "erreur", "Lignes non recopiées dans Notion : " + e.message));
  } catch (e) { $("lignes").innerHTML = `<p class="encadre erreur">${esc(e.message)}</p>`; }
}
const modifiable = () => D.mois >= A.decaleMois(courant, -1) && D.mois <= A.decaleMois(courant, 1);

function dessine() {
  const l = visibles(D.lignes).filter((x) => !vide(x));
  const reste = l.filter((x) => x.statut === "À valider").length, aSaisir = l.filter((x) => x.statut === "Validé").length;
  $("resume").textContent = l.length ? `${l.length} remise${l.length > 1 ? "s" : ""}, ${montant(l.reduce((s, x) => s + (x.erreur ? 0 : somme(x)), 0))} au total. ${reste} à valider, ${aSaisir} à saisir dans XIMI.` : "";
  $("alertes").innerHTML = D.alertes.map((a) => `<p class="encadre attention">${esc(a)}</p>`).join("");
  $("lignes").innerHTML = l.length ? l.map(carte).join("") : `<p class="encadre ok">Aucune remise à faire sur la facture de ${esc(A.libelleMois(D.mois))}.</p>`;
  const p = visibles(D.presences);
  $("t-presence").textContent = `Jours de présence en ${A.libelleMois(D.moisPresence)}`;
  $("presence").innerHTML = `<tr><th>Colocataire</th><th>Maison</th><th class="n">Présent</th><th class="n">Absent</th></tr>` + p.map((x) => `<tr><td>${esc(x.nom)}${x.forfaitsIncomplets ? ' <span class="puce attention">forfait à compléter</span>' : ""}</td><td>${esc(x.maison)}${x.chambre ? ", " + esc(x.chambre) : ""}</td><td class="n">${x.present}</td><td class="n">${x.absent}</td></tr>`).join("")
    + `<tr><th>Total</th><th></th><th class="n">${p.reduce((s, x) => s + x.present, 0)}</th><th class="n">${p.reduce((s, x) => s + x.absent, 0)}</th></tr>`;
}

function carte(l) {
  const id = esc(l.occupationId), ouverte = l.statut === "À valider" && modifiable();
  if (l.erreur) return `<div class="carte"><h3>${esc(l.nom)}</h3><p class="encadre erreur">${esc(l.erreur)}</p></div>`;
  const ancien = l.regime === "Ancien contrat", corrige = l.remiseCourses !== l.courses || l.remiseServices !== l.services;
  return `<div class="carte" data-id="${id}"><div class="remise"><div><h3>${esc(l.nom)}</h3><p style="margin:2px 0 8px;color:var(--texte2);font-size:14px">${esc(l.maison)}${l.chambre ? ", " + esc(l.chambre) : ""}</p></div><div class="total">${l.manque.length ? "À compléter" : montant(somme(l))}</div></div>
    <span class="puce ${l.statut === "Saisi dans XIMI" ? "ok" : l.statut === "À valider" ? "attention" : ""}">${esc(l.statut)}</span>${ancien ? '<span class="puce attention">Ancien contrat</span>' : ""}${somme(l) < 0 ? '<span class="puce attention">Reprise d\'une remise</span>' : ""}
    <ul>${l.absences.map((a) => `<li>${esc(a.motif)} : départ le ${dateFr(a.depart)}, ${a.retour ? "retour le " + dateFr(a.retour) + " (" + a.jours + " j pleins)" : "retour inconnu"}</li>`).join("")}${l.lignes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    ${l.manque.length ? `<p class="encadre erreur">Forfait ${esc(l.manque.join(" et "))} absent du suivi de facturation. Complétez-le dans Notion, puis rechargez la page.</p>` : ""}
    ${corrige ? `<p class="encadre info">Montant corrigé (calcul : ${montant(l.courses + l.services)}).</p>` : ""}${!ouverte && l.commentaire ? `<p class="encadre info">${esc(l.commentaire)}</p>` : ""}
    ${l.ecartSuivant ? `<p class="encadre attention">L'absence a changé depuis la validation. Un écart de ${montant(l.ecartSuivant.courses + l.ecartSuivant.services)} passera sur une prochaine facture.</p>` : ""}
    ${ouverte && !l.manque.length ? `${ancien ? `<label class="encadre attention" style="display:flex;gap:8px"><input type="checkbox" data-r="ancien" style="width:auto"> Calcul fait avec la règle des nouveaux contrats. Je confirme le montant pour cet ancien contrat.</label>` : ""}
      <details class="corriger"><summary>Corriger le montant</summary><div class="grille-2"><div class="champ"><label>Remise courses (€)</label><input data-r="c" inputmode="decimal" value="${String(l.courses).replace(".", ",")}"></div>
      <div class="champ"><label>Remise services (€)</label><input data-r="s" inputmode="decimal" value="${String(l.services).replace(".", ",")}"></div></div><div class="champ"><label>Pourquoi ?</label><input data-r="pourquoi" maxlength="300" value="${esc(l.commentaire)}"></div></details>` : ""}
    <div class="actions">${ouverte && !l.manque.length ? `<span></span><button type="button" class="bouton" data-a="valider">Valider la remise</button>` : ""}
      ${l.statut === "Validé" && modifiable() ? `<button type="button" class="bouton second" data-a="rouvrir">Rouvrir</button><button type="button" class="bouton" data-a="ximi">C'est saisi dans XIMI</button>` : ""}</div></div>`;
}
const nombre = (v) => { const t = String(v).replace(/[\s€]/g, "").replace(",", "."); return /^-?\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN; };
$("lignes").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-a]"); if (!b) return;
  const c = b.closest("[data-id]"), l = D.lignes.find((x) => x.occupationId === c.dataset.id), q = (r) => c.querySelector(`[data-r="${r}"]`);
  const corps = { action: b.dataset.a, mois: D.mois, occupationId: l.occupationId };
  if (b.dataset.a === "valider") Object.assign(corps, { courses: l.courses, services: l.services, remiseCourses: nombre(q("c").value), remiseServices: nombre(q("s").value), commentaire: q("pourquoi").value, confirmeAncien: !!(q("ancien") && q("ancien").checked) });
  b.disabled = true; affiche($("msg"), false);
  try { await api("/api/remises", corps); await charge(); } catch (x) { message($("msg"), "erreur", x.message); b.disabled = false; }
});
$("csv").onclick = () => {
  // Une cellule qui commence par = + - @ serait exécutée comme une formule par Excel.
  const cel = (v) => { const t = String(v ?? ""); return `"${(/^[=+\-@]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`; };
  const t = [["Maison", "Chambre", "Colocataire", "Mois", "Jours du séjour", "Présent", "Absent", "Forfait courses"], ...visibles(D.presences).map((x) => [x.maison, x.chambre, x.nom, D.moisPresence, x.sejour, x.present, x.absent, x.courses == null ? "" : String(x.courses).replace(".", ",")])];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + t.map((r) => r.map(cel).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `presence-${D.moisPresence}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
charge();
