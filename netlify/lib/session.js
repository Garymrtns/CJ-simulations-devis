// @ts-check
/**
 * Connexion Microsoft 365 et droits par personne pour L'Application.
 *
 * - Connexion par le compte Microsoft 365 de Chez Jeannette (annuaire de l'organisation
 *   uniquement). La session est un cookie signé côté serveur (HMAC), illisible et
 *   inmodifiable par le navigateur.
 * - Droits : modules ouverts personne par personne depuis l'administration. Le serveur
 *   vérifie le droit à CHAQUE appel ; l'écran ne fait que masquer.
 *
 * Variables Netlify :
 *   AUTH_CLIENT_ID, AUTH_CLIENT_SECRET  inscription Entra « L'Application - connexion »
 *   M365_TENANT_ID                      annuaire Chez Jeannette (déjà présent)
 *   SESSION_SECRET                      longue valeur aléatoire qui signe les sessions
 *   AUTH_DOMAINE                        domaine e-mail accepté (défaut chezjeannette.fr)
 *   ADMINS                              e-mails des administrateurs (obligatoire pour l'administration)
 *
 * Les modules ouverts à chaque personne se règlent dans l'administration de l'application
 * (registre netlify/lib/acces.js) : Devis pour tous par défaut.
 *
 * Tant que AUTH_CLIENT_ID, AUTH_CLIENT_SECRET et SESSION_SECRET ne sont pas tous
 * renseignés, l'application reste sur le mot de passe d'équipe (MOT_DE_PASSE) et
 * seul le module Devis fonctionne : on peut donc la mettre en ligne avant la fin
 * du réglage Microsoft 365, sans rien casser.
 */

import { createHmac, timingSafeEqual, randomBytes, createHash } from "node:crypto";
import { modulesDe as modulesRegistre, noteConnexion, estAdmin } from "./acces.js";
import { envoieNotification } from "./notifications.js";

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
  { id: "absence", libelle: "Absence d'un colocataire", rubrique: "Vie du séjour", url: "/absence.html" },
  { id: "remises", libelle: "Remises du mois", rubrique: "Facturation", url: "/remises.html" },
];
const IDS = MODULES.map((m) => m.id);

const DUREE_SESSION = 14 * 24 * 3600; // 14 jours : une connexion toutes les deux semaines par appareil
const COOKIE = "cj_session";
const COOKIE_AUTH = "cj_auth";
const COOKIE_APPAREIL = "cj_appareil"; // repère durable de l'appareil, pour l'alerte « nouvelle connexion »
const DUREE_APPAREIL = 2 * 365 * 24 * 3600;

const liste = (v) => String(v || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

export function configAuth(env = process.env) {
  return {
    active: Boolean(env.AUTH_CLIENT_ID && env.AUTH_CLIENT_SECRET && env.SESSION_SECRET && env.M365_TENANT_ID),
    tenant: String(env.M365_TENANT_ID || "").trim(),
    // Identifiant (GUID) de l'annuaire, si M365_TENANT_ID est écrit sous forme de domaine (ex. chezjeannette.fr).
    tenantId: String(env.AUTH_TENANT_ID || "").trim().toLowerCase(),
    clientId: String(env.AUTH_CLIENT_ID || "").trim(),
    secret: env.AUTH_CLIENT_SECRET || "",
    cleSession: env.SESSION_SECRET || "",
    domaine: (env.AUTH_DOMAINE || "chezjeannette.fr").toLowerCase(),
    alerteConnexion: liste(env.ADMINS || ""),
    motDePasse: env.MOT_DE_PASSE || "",
  };
}

/** Modules ouverts à une personne (registre de l'administration). */
export const modulesDe = (email) => modulesRegistre(email);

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
/** @returns {Promise<{email: string, nom: string, modules: string[], admin: boolean}|null>} */
export async function lisSession(req, c = configAuth()) {
  const s = verifie(litCookie(req, COOKIE), c.cleSession);
  if (!s) return null;
  return { email: s.email, nom: s.nom, modules: await modulesDe(s.email), admin: estAdmin(s.email) };
}

export function cookieSession(utilisateur, c = configAuth()) {
  const exp = Math.floor(Date.now() / 1000) + DUREE_SESSION;
  return cookie(COOKIE, signe({ email: utilisateur.email, nom: utilisateur.nom, exp }, c.cleSession), DUREE_SESSION);
}
export const cookieSortie = () => cookie(COOKIE, "", 0);

/**
 * Contrôle d'accès d'une fonction serveur.
 * Module « admin » : réservé aux administrateurs.
 * @returns {Promise<{ok: true, utilisateur: {email: string, nom: string, modules: string[], admin: boolean}|null} | {ok: false, reponse: Response}>}
 */
export async function autorise(req, module, c = configAuth()) {
  if (!c.active) {
    // Mode transitoire : mot de passe d'équipe, module Devis seulement.
    if (module === "devis" && c.motDePasse && req.headers.get("x-cle") === c.motDePasse) return { ok: true, utilisateur: null };
    return { ok: false, reponse: Response.json({ erreur: "Accès refusé", connexion: "cle" }, { status: 401 }) };
  }
  const u = await lisSession(req, c);
  if (!u) return { ok: false, reponse: Response.json({ erreur: "Connexion nécessaire", connexion: "m365" }, { status: 401 }) };
  if (module === "admin" ? !u.admin : !u.modules.includes(module)) return { ok: false, reponse: Response.json({ erreur: "Ce module n'est pas encore ouvert pour vous." }, { status: 403 }) };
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
  // Contrôles : jeton émis pour notre application (aud), par l'annuaire attendu (tid / iss).
  // M365_TENANT_ID peut être un GUID ou un nom de domaine ; dans ce second cas, l'annuaire est celui qui a émis
  // le jeton sur le point d'accès propre au domaine (application à locataire unique), ou AUTH_TENANT_ID s'il est fourni.
  const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const tid = String(claims.tid || "").toLowerCase();
  const attendu = GUID.test(c.tenant) ? c.tenant.toLowerCase() : c.tenantId;
  if (claims.aud !== c.clientId) return echec("jeton émis pour une autre application");
  if (!GUID.test(tid) || claims.iss !== `https://login.microsoftonline.com/${tid}/v2.0`) return echec("jeton Microsoft non reconnu");
  if (attendu && tid !== attendu) return echec("compte extérieur à Chez Jeannette");
  if (!email.endsWith("@" + c.domaine)) return echec("seuls les comptes @" + c.domaine + " sont acceptés");
  const utilisateur = { email, nom: String(claims.name || email) };
  const h = new Headers({ location: tmp.retour || "/" });
  h.append("set-cookie", cookieSession(utilisateur, c));
  h.append("set-cookie", cookie(COOKIE_AUTH, "", 0));
  // Nouvel appareil (ou autre navigateur, ou cookies effacés) : repère posé et alerte à l'administrateur.
  const nouvelAppareil = !litCookie(req, COOKIE_APPAREIL);
  if (nouvelAppareil) h.append("set-cookie", cookie(COOKIE_APPAREIL, b64(randomBytes(12)), DUREE_APPAREIL));
  let premiere = false;
  try { ({ premiere } = await noteConnexion(utilisateur, nouvelAppareil)); } catch { /* registre indisponible : la connexion passe quand même */ }
  // Alerte à l'administrateur (variable ADMINS) seulement.
  if (nouvelAppareil && c.alerteConnexion.length) await alerteConnexion(req, utilisateur, premiere, c);
  return new Response(null, { status: 302, headers: h });
}

/** Résumé lisible de l'appareil, sans donnée personnelle superflue (pas d'adresse IP). */
export function appareil(ua = "") {
  const sys = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "appareil inconnu";
  const nav = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "navigateur inconnu";
  return `${sys}, ${nav}`;
}

async function alerteConnexion(req, u, premiere, c) {
  let ville = "";
  try { const g = JSON.parse(Buffer.from(req.headers.get("x-nf-geo") || "", "base64").toString("utf8") || "{}"); ville = [g.city, g.country && g.country.name].filter(Boolean).join(", "); } catch { /* lieu inconnu */ }
  await envoieNotification({
    type: "connexion",
    titre: premiere ? `${u.nom} se connecte pour la première fois` : `${u.nom} se connecte depuis un nouvel appareil`,
    objet: [u.nom, premiere ? "première connexion" : "nouvel appareil"],
    auteur: { nom: u.nom, email: u.email }, quand: new Date().toISOString(),
    lignes: [{ champ: "Personne", valeur: `${u.nom} (${u.email})` }, { champ: "Appareil", valeur: appareil(req.headers.get("user-agent") || "") }, ...(ville ? [{ champ: "Lieu approximatif", valeur: ville }] : [])],
    aSavoir: premiere ? ["Accès de base : module Devis. Pour ouvrir d'autres modules, passez par l'administration de L'Application."] : ["Si cette connexion vous surprend, prévenez la personne et l'administrateur Microsoft 365."],
    liens: [{ libelle: "Administration", url: new URL(req.url).origin + "/admin.html" }],
    pied: "Alerte de sécurité envoyée à l'administrateur de L'Application à chaque première connexion sur un appareil. « Répondre » écrit à la personne connectée.",
  }, { destinataires: c.alerteConnexion });
}
