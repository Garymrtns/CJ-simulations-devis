// Génère une page HTML d'aperçu de tous les e-mails de notification CODIR,
// à partir des vrais gabarits et des exemples FICTIFS.
// Usage : node scripts/apercu-notifications.mjs [sortie.html]
import { writeFileSync } from "node:fs";
import { construisNotification, TYPES, DESTINATAIRES_PAR_DEFAUT, EXPEDITEUR_PAR_DEFAUT } from "../netlify/lib/notifications.js";
import { LOGO_EMAIL_PNG } from "../netlify/lib/logo-email.js";
import { EXEMPLES } from "../tests/fixtures/notifications.mjs";

const sortie = process.argv[2] || "apercu-notifications.html";
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const logo = "data:image/png;base64," + LOGO_EMAIL_PNG;

const cartes = EXEMPLES.map((e, i) => {
  const n = construisNotification(e);
  const html = n.html.replace(/cid:logo-cj/g, logo);
  return `<section class="mail" id="m${i}">
  <div class="entete">
    <div><span class="k">De</span> ${esc(EXPEDITEUR_PAR_DEFAUT)}</div>
    <div><span class="k">À</span> ${esc(DESTINATAIRES_PAR_DEFAUT.join(", "))}</div>
    <div><span class="k">Répondre à</span> ${esc(e.auteur.email || "—")}</div>
    <div class="objet">${esc(n.objet)}</div>
  </div>
  <iframe title="${esc(n.objet)}" srcdoc="${esc(html)}" loading="lazy"></iframe>
</section>`;
}).join("\n");

const sommaire = EXEMPLES.map((e, i) => `<a href="#m${i}">${esc(TYPES[e.type].libelle)}</a>`).join("");

writeFileSync(sortie, `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Exemples d’e-mails de notification CODIR</title>
<style>
body{margin:0;font-family:Poppins,Arial,sans-serif;background:#F4F4FC;color:#2B2E71}
header{padding:28px 24px 8px;max-width:760px;margin:0 auto}
h1{font-size:24px;margin:0 0 8px}
p{color:#46437F;line-height:1.55;font-size:15px}
nav{position:sticky;top:0;background:#F4F4FCee;padding:10px 24px;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;z-index:2;border-bottom:1px solid #DCDAF0}
nav a{font-size:13px;padding:5px 11px;border-radius:999px;background:#fff;border:1px solid #DCDAF0;color:#3C33C3;text-decoration:none}
main{max-width:760px;margin:0 auto;padding:16px 16px 60px}
.mail{background:#fff;border-radius:14px;margin:26px 0;box-shadow:0 1px 3px #2B2E7122;overflow:hidden}
.entete{padding:14px 18px;border-bottom:1px solid #DCDAF0;font-size:13px;color:#5B5799;line-height:1.7}
.k{display:inline-block;min-width:82px;color:#8F89C4}
.objet{margin-top:6px;font-size:15px;font-weight:600;color:#2B2E71}
iframe{display:block;width:100%;height:760px;border:0}
</style></head><body>
<header><h1>Exemples d’e-mails de notification CODIR</h1>
<p>Un e-mail par saisie validée dans L’Application, envoyé depuis admin@chezjeannette.fr à Gary, Alexandre et Joséphine. Ces e-mails s’ajoutent à l’envoi du devis, qui ne change pas. Toutes les personnes, chambres et montants ci-dessous sont fictifs.</p></header>
<nav>${sommaire}</nav>
<main>${cartes}</main>
<script>
document.querySelectorAll("iframe").forEach(f=>f.addEventListener("load",()=>{try{f.style.height=(f.contentDocument.documentElement.scrollHeight+4)+"px"}catch(e){}}));
</script>
</body></html>`);
console.log("Aperçu écrit : " + sortie);
