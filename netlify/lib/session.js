// @ts-check
/**
 * Connexion Microsoft 365 et droits par personne pour L'Application.
 *
 * - Connexion par le compte Microsoft 365 de Chez Jeannette (annuaire de l'organisation
 *   uniquement). La session est un cookie signé côté serveur (HMAC), illisible et
 *   inmodifiable par le navigateur.
 * - Droits : chaque module est ouvert « à tous » ou « aux testeurs ». Le serveur
 *   vérifie le droit à CHAQUE appel ; l'écran ne fait que masquer.
 *
 * Variables Netlify :
 *   AUTH_CLIENT_ID, AUTH_CLIENT_SECRET  inscription Entra « L'Application - connexion »
 *   M365_TENANT_ID                      annuaire Chez Jeannette (déjà présent)
 *   SESSION_SECRET                      longue valeur aléatoire qui signe les sessions
 *   AUTH_DOMAINE                        domaine e-mail accepté (défaut chezjeannette.fr)
 *   ACCES_TESTEURS                      e-mails des testeurs, séparés par des virgules
 *   MODULES_TOUS                        modules ouverts à toute l'équipe (défaut : devis)
 *
 * Tant que AUTH_CLIENT_ID, AUTH_CLIENT_SECRET et SESSION_SECRET ne sont pas tous
 * renseignés, l'application reste sur le mot de passe d'équipe (MOT_DE_PASSE) et
 * seul le module Devis fonctionne : on peut donc la mettre en ligne avant la fin
 * du réglage Microsoft 365, sans rien casser.
 */

import { createHmac, timingSafeEqual, randomBytes, createHash } from "node:crypto";

/** Tous les modules, dans l'ordre de l'accueil. */
export const MODULES = [
  { id: "devis", libelle: "Faire un devis", rubrique: "Commercial", url: "/devis.html" },
  { id: "prospect", libelle: "Ajouter un prospect chaud", rubrique: "Commercial", url: "/prospect.html" },
  { id: "arrivee", libelle: "Faire entrer quelqu'un", rubrique: "Commercial", url: "/arrivee.html" },
  { id: "modifier-arrivee", libelle: "Modifier une arrivée prévue", rubrique: "Commercial", url: "/modifier-arrivee.html" },
  { id: "transfert", libelle: "Transfert de chambre", rubrique: "Vie du séjour", url: "/transfert.html" },
  { id: "sejour", libelle: "Modifier un séjour / prolonger", rubrique: "Vie du séjour", url: "/sejour.html" },
  { id: "depart", libelle: "Départ", rubrique: "Vie du séjour", url: "/depart.html" },
  { id: "annulation", libelle: "Annuler une arrivée prévue", rubrique: "Vie du séjour", url: "/annulation.html" },
];
const IDS = MODULES.map((m) => m.id);

const DUREE_SESSION = 14 * 24 * 3600; // 14 jours : une connexion toutes les deux semaines par appareil
const COOKIE = "cj_session";
const COOKIE_AUTH = "cj_auth";

const liste = (v) => String(v || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

export function configAuth(env = process.env) {
  return {
    active: Boolean(env.AUTH_CLIENT_ID && env.AUTH_CLIENT_SECRET && env.SESSION_SECRET && env.M365_TENANT_ID),
    tenant: env.M365_TENANT_ID || "",
    clientId: env.AUTH_CLIENT_ID || "",
    secret: env.AUTH_CLIENT_SECRET || "",
    cleSession: env.SESSION_SECRET || "",
    domaine: (env.AUTH_DOMAINE || "chezjeannette.fr").toLowerCase(),
    testeurs: liste(env.ACCES_TESTEURS || "gary@chezjeannette.fr"),
    modulesTous: liste(env.MODULES_TOUS || "devis").filter((m) => IDS.includes(m)),
    motDePasse: env.MOT_DE_PASSE || "",
  };
}

/** Modules ouverts à une personne : tous pour un testeur, ceux « à tous » sinon. */
export function modulesDe(email, c = configAuth()) {
  if (c.testeurs.includes(String(email || "").toLowerCase())) return [...IDS];
  return IDS.filter((m) => c.modulesTous.includes(m));
}

/* ------------------------------------------------------------ signature */
const b64 = (buf) => Buffer.from(buf).toString("base64url");
function signe(objet, cle) {
  const corps = b64(JSON.stringify(objet));
  return corps + "." + b64(createHmac("sha256", cle).update(corps).digest());
}
function verifie(jeton, cle) {
  if (!jeton || !cle) return null;
  const [corps, sig] = String(jeton).split(".");
  if (!corps || !sig) return null;
  const attendu = createHmac("sha256", cle).update(corps).digest();
  const recu = Buffer.from(sig, "base64url");
  if (recu.length !== attendu.length || !timingSafeEqual(recu, attendu)) return null;
  try {
    const o = JSON.parse(Buffer.from(corps, "base64url").toString("utf8"));
    if (!o.exp || o.exp < Math.floor(Date.now() / 1000)) return null;
    return o;
  } catch { return null; }
}

/* -------------------------------------------------------------- cookies */
export function litCookie(req, nom) {
  const brut = req.headers.get("cookie") || "";
  for (const part of brut.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === nom) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}
const cookie = (nom, valeur, maxAge) =>
  `${nom}=${encodeURIComponent(valeur)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

/* -------------------------------------------------------------- session */
/** @returns {{email: string, nom: string, modules: string[]}|null} */
export function lisSession(req, c = configAuth()) {
  const s = verifie(litCookie(req, COOKIE), c.cleSession);
  if (!s) return null;
  return { email: s.email, nom: s.nom, modules: modulesDe(s.email, c) };
}

export function cookieSession(utilisateur, c = configAuth()) {
  const exp = Math.floor(Date.now() / 1000) + DUREE_SESSION;
  return cookie(COOKIE, signe({ email: utilisateur.email, nom: utilisateur.nom, exp }, c.cleSession), DUREE_SESSION);
}
export const cookieSortie = () => cookie(COOKIE, "", 0);

/**
 * Contrôle d'accès d'une fonction serveur.
 * @returns {{ok: true, utilisateur: {email: string, nom: string, modules: string[]}|null} | {ok: false, reponse: Response}}
 */
export function autorise(req, module, c = configAuth()) {
  if (!c.active) {
    // Mode transitoire : mot de passe d'équipe, module Devis seulement.
    if (module === "devis" && c.motDePasse && req.headers.get("x-cle") === c.motDePasse) return { ok: true, utilisateur: null };
    return { ok: false, reponse: Response.json({ erreur: "Accès refusé", connexion: "cle" }, { status: 401 }) };
  }
  const u = lisSession(req, c);
  if (!u) return { ok: false, reponse: Response.json({ erreur: "Connexion nécessaire", connexion: "m365" }, { status: 401 }) };
  if (!u.modules.includes(module)) return { ok: false, reponse: Response.json({ erreur: "Ce module n'est pas encore ouvert pour vous." }, { status: 403 }) };
  return { ok: true, utilisateur: u };
}

/* ------------------------------------------------------ connexion OIDC */
const pkce = () => {
  const verifier = b64(randomBytes(32));
  return { verifier, challenge: b64(createHash("sha256").update(verifier).digest()) };
};

/** Redirection vers la page de connexion Microsoft. */
export function debutConnexion(req, c = configAuth()) {
  const url = new URL(req.url);
  const retour = url.searchParams.get("retour") || "/";
  const etat = b64(randomBytes(16));
  const { verifier, challenge } = pkce();
  const vers = new URL(`https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/authorize`);
  vers.search = new URLSearchParams({
    client_id: c.clientId, response_type: "code", response_mode: "query",
    redirect_uri: `${url.origin}/api/auth/retour`, scope: "openid profile email",
    state: etat, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account",
  }).toString();
  const tmp = signe({ etat, verifier, retour: retour.startsWith("/") && !retour.startsWith("//") ? retour : "/", exp: Math.floor(Date.now() / 1000) + 600 }, c.cleSession);
  return new Response(null, { status: 302, headers: { location: vers.toString(), "set-cookie": cookie(COOKIE_AUTH, tmp, 600) } });
}

/** Retour de Microsoft : échange du code, contrôles, création de la session. */
export async function finConnexion(req, c = configAuth(), f = fetch) {
  const url = new URL(req.url);
  const echec = (motif) => new Response(null, { status: 302, headers: { location: "/connexion.html?erreur=" + encodeURIComponent(motif), "set-cookie": cookie(COOKIE_AUTH, "", 0) } });
  if (url.searchParams.get("error")) return echec(url.searchParams.get("error_description") || "connexion refusée");
  const tmp = verifie(litCookie(req, COOKIE_AUTH), c.cleSession);
  if (!tmp || tmp.etat !== url.searchParams.get("state")) return echec("connexion expirée, recommencez");
  const r = await f(`https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId, client_secret: c.secret, grant_type: "authorization_code",
      code: url.searchParams.get("code") || "", redirect_uri: `${url.origin}/api/auth/retour`, code_verifier: tmp.verifier,
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id_token) return echec("Microsoft 365 : " + (j.error_description || j.error || r.status));
  // Le jeton vient directement de Microsoft par le canal serveur (TLS) : ses informations font foi.
  let claims;
  try { claims = JSON.parse(Buffer.from(j.id_token.split(".")[1], "base64url").toString("utf8")); } catch { return echec("réponse Microsoft illisible"); }
  const email = String(claims.email || claims.preferred_username || "").toLowerCase();
  if (claims.tid !== c.tenant || claims.aud !== c.clientId) return echec("compte extérieur à Chez Jeannette");
  if (!email.endsWith("@" + c.domaine)) return echec("seuls les comptes @" + c.domaine + " sont acceptés");
  const utilisateur = { email, nom: String(claims.name || email) };
  const h = new Headers({ location: tmp.retour || "/" });
  h.append("set-cookie", cookieSession(utilisateur, c));
  h.append("set-cookie", cookie(COOKIE_AUTH, "", 0));
  return new Response(null, { status: 302, headers: h });
}
