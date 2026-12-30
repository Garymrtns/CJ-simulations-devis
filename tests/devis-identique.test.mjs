// Garantit que le module Devis de L'Application écrit dans Notion EXACTEMENT ce qu'écrit
// le simulateur en production (commit 71bc293), et que la seule différence est l'e-mail CODIR.
// Usage : node --test tests/  (la version de production est extraite de git, branche main).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEVIS } from "./fixtures/devis-rueil-ch2.mjs";

const RACINE = resolve(import.meta.dirname, "..");
const ENV = { NOTION_TOKEN: "x", MOT_DE_PASSE: "cle", M365_TENANT_ID: "t", M365_CLIENT_ID: "c", M365_CLIENT_SECRET: "s", M365_EXPEDITEUR: "devis@chezjeannette.fr" };

/** Copie la version de production dans un dossier temporaire et renvoie le chemin du module. */
function versionProduction() {
  const dir = mkdtempSync(join(tmpdir(), "cj-prod-"));
  mkdirSync(join(dir, "lib"));
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(join(dir, "devis.js"), execSync("git show origin/main:netlify/functions/devis.js", { cwd: RACINE }).toString().replace("../lib/logo.js", "./lib/logo.js"));
  writeFileSync(join(dir, "lib", "logo.js"), execSync("git show origin/main:netlify/lib/logo.js", { cwd: RACINE }));
  symlinkSync(join(RACINE, "node_modules"), join(dir, "node_modules"));
  return join(dir, "devis.js");
}

/** Lance le gestionnaire avec Notion et Microsoft simulés ; renvoie les appels et la réponse. */
async function lance(chemin, { panneCodir = false } = {}) {
  const appels = [];
  const avant = globalThis.fetch;
  Object.assign(process.env, ENV);
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    appels.push({ url: u, methode: init.method || "GET", corps: typeof init.body === "string" ? init.body : null });
    if (u.includes("/file_uploads") && !u.includes("/send")) return Response.json({ id: "fichier-1", upload_url: "https://api.notion.com/v1/file_uploads/fichier-1/send" });
    if (u.includes("/file_uploads/") && u.endsWith("/send")) return Response.json({ id: "fichier-1", status: "uploaded" });
    if (u.endsWith("/pages")) return Response.json({ id: "page-1", url: "https://www.notion.so/page-1" });
    if (u.startsWith("https://api.notion.com/v1/users/")) return Response.json({ name: "Joséphine Cordellier", person: { email: "josephine@chezjeannette.fr" } });
    if (u.includes("oauth2")) return Response.json({ access_token: "jeton" });
    if (u.includes("sendMail") && panneCodir && u.includes(encodeURIComponent("admin@chezjeannette.fr"))) throw new Error("réseau coupé");
    if (u.includes("sendMail")) return new Response(null, { status: 202 });
    return Response.json({});
  };
  try {
    const { default: gestionnaire } = await import(chemin + "?v=" + Math.random());
    const rep = await gestionnaire(new Request("https://x/api/devis", { method: "POST", headers: { "x-cle": "cle", "content-type": "application/json" }, body: JSON.stringify(DEVIS) }));
    return { appels, reponse: await rep.json(), statut: rep.status };
  } finally { globalThis.fetch = avant; }
}

test("le PDF et le contenu de la page sont identiques à la production ; e-mail à l'émettrice avec le PDF ; la ligne va dans la nouvelle base DEVIS", async () => {
  const prod = await lance(versionProduction());
  const app = await lance(join(RACINE, "netlify/functions/devis.js"));
  assert.equal(prod.statut, 200); assert.equal(app.statut, 200);

  const page = (r) => r.appels.find((a) => a.url.endsWith("/pages"));
  // Contenu de la page (récapitulatif) identique ; la ligne va dans la nouvelle base DEVIS, avec les données en colonnes.
  const ligneApp = JSON.parse(page(app).corps), ligneProd = JSON.parse(page(prod).corps);
  assert.deepEqual(ligneApp.children, ligneProd.children, "contenu de la page du devis");
  assert.equal(ligneApp.parent.data_source_id, "44570343-bf38-81ee-89ad-000bc4dce927", "nouvelle base DEVIS");
  const pr = ligneApp.properties;
  assert.equal(pr["Nom"].title[0].text.content, "BASILE Jeanne");
  assert.equal(pr["N° devis"].rich_text[0].text.content, "DEV-20270104-45EF");
  assert.equal(pr["Statut"].select.name, "Créé");
  assert.deepEqual(pr["Chambre"].relation, [{ id: "page-chambre-rueil-02" }]);
  assert.equal(pr["Configuration"].select.name, "Une personne");
  assert.equal(pr["Type de séjour"].select.name, "Permanent");
  assert.equal(pr["Niveau d'aide"].select.name, "AIDE 1");
  assert.equal(pr["Total brut"].number, 4180);
  assert.equal(pr["Crédit d'impôt"].number, -562.5);
  assert.equal(pr["Reste à charge"].number, 3617.5);
  assert.equal(pr["Frais de coordination"].number, 890);
  assert.ok(pr["PDF"].files.length === 1, "PDF joint dans la colonne PDF");

  const mailEmettrice = (r) => r.appels.filter((a) => a.url.includes("sendMail") && a.url.includes(encodeURIComponent("devis@chezjeannette.fr")));
  assert.equal(mailEmettrice(app).length, 1);
  const sansPdf = (c) => { const m = JSON.parse(c); m.message.attachments.forEach((x) => delete x.contentBytes); return m; };
  // E-mail à l'émettrice : même objet, mêmes destinataire et pièce jointe ; seul le texte a été mis à jour (statut « Créé »).
  const mA = sansPdf(mailEmettrice(app)[0].corps).message, mP = sansPdf(mailEmettrice(prod)[0].corps).message;
  assert.equal(mA.subject, mP.subject);
  assert.deepEqual(mA.toRecipients, mP.toRecipients);
  assert.deepEqual(mA.attachments, mP.attachments, "même PDF joint (nom et type)");
  assert.match(mA.body.content, /statut « Créé »/);

  assert.equal(app.reponse.fichier, prod.reponse.fichier);
  assert.equal(app.reponse.pdf, true);
  assert.ok(app.reponse.pdfBase64.length > 1000 && Math.abs(app.reponse.pdfBase64.length - prod.reponse.pdfBase64.length) < 200, "PDF de même taille (seules les dates de fabrication diffèrent)");
});

test("en plus : un e-mail d'information depuis admin@, avec le PDF joint", async () => {
  const prod = await lance(versionProduction());
  const app = await lance(join(RACINE, "netlify/functions/devis.js"));
  const mails = (r) => r.appels.filter((a) => a.url.includes("sendMail"));
  assert.equal(mails(prod).length, 1);
  assert.equal(mails(app).length, 2);
  const codir = mails(app).find((a) => a.url.includes(encodeURIComponent("admin@chezjeannette.fr")));
  const m = JSON.parse(codir.corps).message;
  assert.match(m.subject, /^\[CJ\] Devis créé · BASILE Jeanne · Rueil-Malmaison, Chambre 2 · 3 618 €\/mois/);
  assert.deepEqual(m.toRecipients.map((x) => x.emailAddress.address), ["gary@chezjeannette.fr", "alexandre@chezjeannette.fr", "josephine@chezjeannette.fr"]);
  assert.equal(m.replyTo[0].emailAddress.address, "josephine@chezjeannette.fr");
  const pdf = m.attachments.find((x) => x.contentType === "application/pdf");
  assert.ok(pdf && pdf.name === app.reponse.fichier && pdf.contentBytes.length > 1000, "PDF du devis joint à l'e-mail d'information");
  assert.equal(app.reponse.notifCodir.envoye, true);
});

test("une panne de l'e-mail CODIR ne change rien au devis", async () => {
  const app = await lance(join(RACINE, "netlify/functions/devis.js"), { panneCodir: true });
  assert.equal(app.statut, 200);
  assert.equal(app.reponse.pdf, true);
  assert.equal(app.reponse.email.envoye, true);
  assert.deepEqual(app.reponse.notifCodir, { envoye: false, motif: "réseau coupé" });
});
