// Tests des notifications CODIR : node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { construisNotification, envoieNotification, configNotifications, TYPES, DESTINATAIRES_PAR_DEFAUT } from "../netlify/lib/notifications.js";
import { EXEMPLES } from "./fixtures/notifications.mjs";

test("chaque type de saisie a un exemple et se construit", () => {
  const types = new Set(EXEMPLES.map((e) => e.type));
  for (const t of Object.keys(TYPES)) assert.ok(types.has(t), "exemple manquant : " + t);
  for (const e of EXEMPLES) {
    const n = construisNotification(e);
    assert.ok(n.objet.startsWith("[CJ] " + TYPES[e.type].libelle), n.objet);
    assert.ok(n.html.includes(e.auteur.nom));
    assert.ok(n.texte.length > 20);
  }
});

test("le texte saisi est échappé", () => {
  const n = construisNotification({ ...EXEMPLES[0], titre: "<script>x</script>" });
  assert.ok(!n.html.includes("<script>x"));
  assert.ok(n.html.includes("&lt;script&gt;"));
});

test("aucune date de naissance ni coordonnée dans l'e-mail", () => {
  const n = construisNotification({ ...EXEMPLES[3], lignes: [...EXEMPLES[3].lignes, { champ: "Date de naissance", valeur: "01/02/1940" }, { champ: "Téléphone", valeur: "0600000000" }] });
  assert.ok(!n.html.includes("1940"));
  assert.ok(!n.html.includes("0600000000"));
});

test("destinataires et expéditeur par défaut", () => {
  const c = configNotifications({});
  assert.deepEqual(c.destinataires, DESTINATAIRES_PAR_DEFAUT);
  assert.equal(c.expediteur, "admin@chezjeannette.fr");
  assert.equal(c.active, true);
});

test("un envoi impossible ne lève jamais d'erreur", async () => {
  assert.deepEqual(await envoieNotification(EXEMPLES[0], { env: {} }), { envoye: false, motif: "Microsoft 365 pas configuré" });
  assert.equal((await envoieNotification(EXEMPLES[0], { env: { NOTIF_ACTIVE: "non" } })).envoye, false);
  const enPanne = async () => { throw new Error("réseau coupé"); };
  const r = await envoieNotification(EXEMPLES[0], { env: { M365_TENANT_ID: "t", M365_CLIENT_ID: "c", M365_CLIENT_SECRET: "s" }, fetchImpl: /** @type {any} */ (enPanne) });
  assert.deepEqual(r, { envoye: false, motif: "réseau coupé" });
});

test("l'envoi part d'admin@, vers les trois destinataires, réponse à l'auteur", async () => {
  const appels = [];
  const faux = async (url, init) => {
    appels.push({ url, init });
    if (String(url).includes("oauth2")) return new Response(JSON.stringify({ access_token: "jeton" }), { status: 200 });
    return new Response(null, { status: 202 });
  };
  const r = await envoieNotification(EXEMPLES[3], { env: { M365_TENANT_ID: "t", M365_CLIENT_ID: "c", M365_CLIENT_SECRET: "s" }, fetchImpl: /** @type {any} */ (faux) });
  assert.equal(r.envoye, true);
  assert.ok(appels[1].url.includes(encodeURIComponent("admin@chezjeannette.fr")));
  const corps = JSON.parse(appels[1].init.body);
  assert.deepEqual(corps.message.toRecipients.map((x) => x.emailAddress.address), DESTINATAIRES_PAR_DEFAUT);
  assert.equal(corps.message.replyTo[0].emailAddress.address, "marion@chezjeannette.fr");
  assert.equal(corps.message.attachments[0].contentId, "logo-cj");
});

test("propriétés du journal selon le résultat d'envoi", async () => {
  const { proprietesJournal } = await import("../netlify/lib/notifications.js");
  assert.deepEqual(proprietesJournal({ envoye: true }), { "Notification CODIR envoyée": { checkbox: true }, "Motif notification": { rich_text: [] } });
  const echec = proprietesJournal({ envoye: false, motif: "Microsoft 365 : boîte introuvable" });
  assert.equal(echec["Notification CODIR envoyée"].checkbox, false);
  assert.equal(echec["Motif notification"].rich_text[0].text.content, "Microsoft 365 : boîte introuvable");
});
