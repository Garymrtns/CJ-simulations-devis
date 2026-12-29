// Connexion Microsoft 365, droits par module (registre de l'administration), alerte « nouvelle connexion ».
// Adresses fictives : domaine exemple.fr.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { _stockageMemoire, changeModules } from "../netlify/lib/acces.js";

const ENV = { AUTH_CLIENT_ID: "app", AUTH_CLIENT_SECRET: "s", SESSION_SECRET: "cle-de-test-tres-longue", M365_TENANT_ID: "2a413b2d-0000-4000-8000-000000000001",
  AUTH_DOMAINE: "exemple.fr", ADMINS: "admin@exemple.fr", M365_CLIENT_ID: "c", M365_CLIENT_SECRET: "s" };
Object.assign(process.env, ENV);
const { configAuth, modulesDe, autorise, cookieSession, lisSession, finConnexion, debutConnexion, appareil } = await import("../netlify/lib/session.js");
const c = configAuth(ENV);
const req = (cookie, url = "https://app.test/api/x", ua = "") => new Request(url, { headers: { ...(cookie ? { cookie } : {}), ...(ua ? { "user-agent": ua } : {}) } });
const valeurCookie = (setCookie) => setCookie.split(";")[0];
let mails;
beforeEach(() => {
  _stockageMemoire(); mails = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("oauth2")) return Response.json({ access_token: "j" });
    if (String(url).includes("sendMail")) { mails.push(JSON.parse(init.body).message); return new Response(null, { status: 202 }); }
    throw new Error("réseau inattendu " + url);
  };
});

test("droits : l'administrateur voit tout ; une nouvelle personne a le seul Devis ; l'administration ouvre des modules", async () => {
  assert.equal((await modulesDe("admin@exemple.fr")).length, 8);
  assert.deepEqual(await modulesDe("commerciale@exemple.fr"), ["devis"]);
  await changeModules("commerciale@exemple.fr", ["devis", "prospect", "inconnu"], "admin@exemple.fr");
  assert.deepEqual(await modulesDe("commerciale@exemple.fr"), ["devis", "prospect"]);
  await changeModules("commerciale@exemple.fr", [], "admin@exemple.fr");
  assert.deepEqual(await modulesDe("commerciale@exemple.fr"), []);
});

test("session signée : lue si intacte, refusée si modifiée", async () => {
  const ck = valeurCookie(cookieSession({ email: "commerciale@exemple.fr", nom: "Camille" }, c));
  assert.equal((await lisSession(req(ck), c)).email, "commerciale@exemple.fr");
  const [nom, val] = ck.split("=");
  const sig = decodeURIComponent(val).split(".")[1];
  const faux = Buffer.from(JSON.stringify({ email: "admin@exemple.fr", nom: "x", exp: 9999999999 })).toString("base64url");
  assert.equal(await lisSession(req(`${nom}=${faux}.${sig}`), c), null);
  assert.equal(await lisSession(req(ck), configAuth({ ...ENV, SESSION_SECRET: "autre" })), null);
});

test("le serveur refuse un module fermé et l'administration aux non-administrateurs", async () => {
  const ck = valeurCookie(cookieSession({ email: "commerciale@exemple.fr", nom: "C" }, c));
  assert.equal((await autorise(req(ck), "devis", c)).ok, true);
  assert.equal((await autorise(req(ck), "arrivee", c)).reponse.status, 403);
  assert.equal((await autorise(req(ck), "admin", c)).reponse.status, 403);
  const ca = valeurCookie(cookieSession({ email: "admin@exemple.fr", nom: "A" }, c));
  assert.equal((await autorise(req(ca), "admin", c)).ok, true);
  assert.equal((await autorise(req(null), "devis", c)).reponse.status, 401);
});

test("mode transitoire : mot de passe d'équipe pour le Devis seulement", async () => {
  const ct = configAuth({ MOT_DE_PASSE: "cle" });
  const r = (cle) => new Request("https://x", { headers: { "x-cle": cle } });
  assert.equal((await autorise(r("cle"), "devis", ct)).ok, true);
  assert.equal((await autorise(r("cle"), "arrivee", ct)).ok, false);
  assert.equal((await autorise(r("mauvaise"), "devis", ct)).ok, false);
});

async function connexion(claims, cookieAppareil = "") {
  const debut = debutConnexion(req(null, "https://app.test/api/auth/connexion?retour=/arrivee.html"), c);
  const loc = new URL(debut.headers.get("location"));
  assert.equal(loc.hostname, "login.microsoftonline.com");
  const etat = loc.searchParams.get("state");
  const tmp = valeurCookie(debut.headers.get("set-cookie"));
  const idToken = "x." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".y";
  const faux = async () => Response.json({ id_token: idToken });
  return finConnexion(req([tmp, cookieAppareil].filter(Boolean).join("; "), `https://app.test/api/auth/retour?code=abc&state=${etat}`, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1"), c, faux);
}
const CLAIMS = { tid: "2a413b2d-0000-4000-8000-000000000001", iss: "https://login.microsoftonline.com/2a413b2d-0000-4000-8000-000000000001/v2.0", aud: "app", email: "Commerciale@exemple.fr", name: "Camille Dupont" };

test("première connexion : session, retour à la page demandée, alerte à l'administrateur", async () => {
  const r = await connexion(CLAIMS);
  assert.equal(r.headers.get("location"), "/arrivee.html");
  const ck = r.headers.getSetCookie().find((x) => x.startsWith("cj_session="));
  assert.equal((await lisSession(req(valeurCookie(ck)), c)).email, "commerciale@exemple.fr");
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /^\[CJ\] Nouvelle connexion · Camille Dupont · première connexion/);
  assert.deepEqual(mails[0].toRecipients.map((x) => x.emailAddress.address), ["admin@exemple.fr"]);
  assert.match(mails[0].body.content, /iPhone, Safari/);
});

test("appareil déjà connu : pas d'alerte ; nouvel appareil : alerte « nouvel appareil »", async () => {
  const r1 = await connexion(CLAIMS);
  const appareilCk = valeurCookie(r1.headers.getSetCookie().find((x) => x.startsWith("cj_appareil=")));
  mails = [];
  await connexion(CLAIMS, appareilCk);
  assert.equal(mails.length, 0);
  await connexion(CLAIMS);
  assert.match(mails[0].subject, /nouvel appareil/);
});

test("connexion refusée : autre annuaire ou autre domaine ; état falsifié", async () => {
  const autre = "99999999-0000-4000-8000-000000000009";
  for (const claims of [{ ...CLAIMS, tid: autre, iss: `https://login.microsoftonline.com/${autre}/v2.0` }, { ...CLAIMS, aud: "autre-app" }, { ...CLAIMS, iss: "https://pirate.test/" }, { ...CLAIMS, email: "x@gmail.com" }]) {
    assert.match((await connexion(claims)).headers.get("location"), /^\/connexion\.html\?erreur=/);
  }
  const debut = debutConnexion(req(null, "https://app.test/api/auth/connexion"), c);
  const tmp = valeurCookie(debut.headers.get("set-cookie"));
  const r = await finConnexion(req(tmp, "https://app.test/api/auth/retour?code=abc&state=pirate"), c, async () => Response.json({}));
  assert.match(decodeURIComponent(r.headers.get("location")), /expirée/);
});

test("résumé d'appareil", () => {
  assert.equal(appareil("Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/131 Safari/537"), "Windows, Chrome");
});

test("réglages : destinataires des e-mails d'information choisis dans l'administration", async () => {
  const { changeReglages } = await import("../netlify/lib/acces.js");
  const { envoieNotification } = await import("../netlify/lib/notifications.js");
  await changeReglages({ destinatairesInfo: ["direction@exemple.fr"] }, "admin@exemple.fr");
  const r = await envoieNotification({ type: "depart", titre: "t", objet: ["x"], auteur: { nom: "A" }, quand: new Date().toISOString(), lignes: [] });
  assert.equal(r.envoye, true);
  assert.deepEqual(mails[0].toRecipients.map((x) => x.emailAddress.address), ["direction@exemple.fr"]);
  assert.ok(!/CODIR/.test(mails[0].body.content));
});

test("M365_TENANT_ID écrit en nom de domaine : connexion acceptée, AUTH_TENANT_ID contrôle l'annuaire", async () => {
  const domaine = { ...c, tenant: "chezjeannette.fr", tenantId: "" };
  const essai = async (cfg, claims) => {
    const debut = debutConnexion(req(null, "https://app.test/api/auth/connexion"), cfg);
    const etat = new URL(debut.headers.get("location")).searchParams.get("state");
    const tmp = valeurCookie(debut.headers.get("set-cookie"));
    const idToken = "x." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".y";
    const r = await finConnexion(req(tmp, `https://app.test/api/auth/retour?code=abc&state=${etat}`), cfg, async () => Response.json({ id_token: idToken }));
    return decodeURIComponent(r.headers.get("location"));
  };
  assert.equal(await essai(domaine, CLAIMS), "/");
  assert.match(await essai({ ...domaine, tenantId: "99999999-0000-4000-8000-000000000009" }, CLAIMS), /compte extérieur/);
});
