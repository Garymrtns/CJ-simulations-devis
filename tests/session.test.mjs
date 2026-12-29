// Connexion Microsoft 365 et droits par module.
import { test } from "node:test";
import assert from "node:assert/strict";
import { configAuth, modulesDe, autorise, cookieSession, lisSession, finConnexion, debutConnexion } from "../netlify/lib/session.js";

const ENV = { AUTH_CLIENT_ID: "app", AUTH_CLIENT_SECRET: "s", SESSION_SECRET: "cle-de-test-tres-longue", M365_TENANT_ID: "tenant-cj" };
const c = configAuth(ENV);
const req = (cookie, url = "https://app.test/api/x") => new Request(url, { headers: cookie ? { cookie } : {} });
const valeurCookie = (setCookie) => setCookie.split(";")[0];

test("droits : Gary testeur voit tout, les autres le seul Devis", () => {
  assert.equal(modulesDe("gary@chezjeannette.fr", c).length, 8);
  assert.deepEqual(modulesDe("josephine@chezjeannette.fr", c), ["devis"]);
  const c2 = configAuth({ ...ENV, ACCES_TESTEURS: "gary@chezjeannette.fr, Marion@chezjeannette.fr", MODULES_TOUS: "devis,prospect" });
  assert.equal(modulesDe("marion@chezjeannette.fr", c2).length, 8);
  assert.deepEqual(modulesDe("josephine@chezjeannette.fr", c2), ["devis", "prospect"]);
});

test("session signée : lue si intacte, refusée si modifiée", () => {
  const ck = valeurCookie(cookieSession({ email: "josephine@chezjeannette.fr", nom: "Joséphine Cordellier" }, c));
  assert.equal(lisSession(req(ck), c).email, "josephine@chezjeannette.fr");
  const [nom, val] = ck.split("=");
  const [corps, sig] = decodeURIComponent(val).split(".");
  const faux = Buffer.from(JSON.stringify({ email: "gary@chezjeannette.fr", nom: "x", exp: 9999999999 })).toString("base64url");
  assert.equal(lisSession(req(`${nom}=${faux}.${sig}`), c), null);
  assert.equal(lisSession(req(ck), configAuth({ ...ENV, SESSION_SECRET: "autre" })), null);
});

test("le serveur refuse un module fermé, même avec une session valide", async () => {
  const ck = valeurCookie(cookieSession({ email: "josephine@chezjeannette.fr", nom: "J" }, c));
  assert.equal(autorise(req(ck), "devis", c).ok, true);
  const r = autorise(req(ck), "arrivee", c);
  assert.equal(r.ok, false); assert.equal(r.reponse.status, 403);
  assert.equal(autorise(req(null), "devis", c).reponse.status, 401);
});

test("mode transitoire : mot de passe d'équipe pour le Devis seulement", () => {
  const ct = configAuth({ MOT_DE_PASSE: "cle" });
  const r = (cle) => new Request("https://x", { headers: { "x-cle": cle } });
  assert.equal(autorise(r("cle"), "devis", ct).ok, true);
  assert.equal(autorise(r("cle"), "arrivee", ct).ok, false);
  assert.equal(autorise(r("mauvaise"), "devis", ct).ok, false);
});

async function connexion(claims) {
  const debut = debutConnexion(req(null, "https://app.test/api/auth/connexion?retour=/arrivee.html"), c);
  const loc = new URL(debut.headers.get("location"));
  assert.equal(loc.hostname, "login.microsoftonline.com");
  assert.ok(loc.pathname.includes("tenant-cj"));
  const etat = loc.searchParams.get("state");
  const tmp = valeurCookie(debut.headers.get("set-cookie"));
  const idToken = "x." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".y";
  const faux = async () => Response.json({ id_token: idToken });
  return finConnexion(req(tmp, `https://app.test/api/auth/retour?code=abc&state=${etat}`), c, faux);
}

test("connexion réussie : session créée, retour à la page demandée", async () => {
  const r = await connexion({ tid: "tenant-cj", aud: "app", email: "Gary@chezjeannette.fr", name: "Gary MARTINS" });
  assert.equal(r.headers.get("location"), "/arrivee.html");
  const ck = r.headers.getSetCookie().find((x) => x.startsWith("cj_session="));
  assert.equal(lisSession(req(valeurCookie(ck)), c).email, "gary@chezjeannette.fr");
});

test("connexion refusée : autre annuaire ou autre domaine", async () => {
  for (const claims of [{ tid: "autre", aud: "app", email: "x@chezjeannette.fr" }, { tid: "tenant-cj", aud: "app", email: "x@gmail.com" }]) {
    const r = await connexion(claims);
    assert.match(r.headers.get("location"), /^\/connexion\.html\?erreur=/);
  }
});

test("état falsifié : refusé", async () => {
  const debut = debutConnexion(req(null, "https://app.test/api/auth/connexion"), c);
  const tmp = valeurCookie(debut.headers.get("set-cookie"));
  const r = await finConnexion(req(tmp, "https://app.test/api/auth/retour?code=abc&state=pirate"), c, async () => Response.json({}));
  assert.match(decodeURIComponent(r.headers.get("location")), /expirée/);
});
