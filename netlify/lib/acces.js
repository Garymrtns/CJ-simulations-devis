// @ts-check
/**
 * Registre des utilisateurs de L'Application et de leurs modules (stockage Netlify Blobs).
 *
 * Une fiche par personne, clé = e-mail en minuscules :
 *   { email, nom, modules: ["devis", ...], premiereConnexion, derniereConnexion, appareils, ajoutePar }
 * - Personne absente du registre : module Devis seulement (réglage de base).
 * - Administrateurs (variable ADMINS, e-mails séparés par des virgules) : tous les modules + l'administration,
 *   quoi que dise le registre, pour qu'un administrateur ne puisse pas s'enfermer dehors.
 * - Les droits sont relus à chaque appel : un changement fait dans l'administration vaut tout de suite.
 */
import { getStore } from "@netlify/blobs";

export const MODULES_IDS = ["devis", "prospect", "arrivee", "modifier-arrivee", "transfert", "sejour", "depart", "annulation", "absence", "remises"];
/** Absences et remises : fermés tant que leurs bases Notion ne sont pas branchées (NOTION_DS_ABSENCES, NOTION_DS_AJUSTEMENTS). */
const branches = (env) => MODULES_IDS.filter((m) => !["absence", "remises"].includes(m) || (env.NOTION_DS_ABSENCES && env.NOTION_DS_AJUSTEMENTS));
export const MODULES_DEFAUT = ["devis"];

let magasin = null;
/** Pour les tests : stockage en mémoire. */
export function _stockageMemoire() {
  const m = new Map();
  magasin = {
    get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null),
    setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); },
    list: async () => ({ blobs: [...m.keys()].map((key) => ({ key })) }),
  };
  return m;
}
function stock() {
  if (!magasin) {
    const s = getStore({ name: "acces-utilisateurs", consistency: "strong" });
    magasin = { get: (k) => s.get(k, { type: "json" }), setJSON: (k, v) => s.setJSON(k, v), list: () => s.list() };
  }
  return magasin;
}

const cle = (email) => String(email || "").trim().toLowerCase();
// Pas d'administrateur par défaut dans le code : la variable ADMINS doit être renseignée dans Netlify.
export const admins = (env = process.env) => String(env.ADMINS || "").split(",").map(cle).filter(Boolean);
export const estAdmin = (email, env = process.env) => admins(env).includes(cle(email));

export async function fiche(email) { return (await stock().get(cle(email))) || null; }

/** Modules ouverts à une personne. */
export async function modulesDe(email, env = process.env) {
  if (estAdmin(email, env)) return branches(env);
  const f = await fiche(email);
  const m = f && Array.isArray(f.modules) ? f.modules : MODULES_DEFAUT;
  return branches(env).filter((x) => m.includes(x));
}

/** Enregistre une connexion. Renvoie la fiche et indique si c'est la toute première fois. */
export async function noteConnexion({ email, nom }, nouvelAppareil) {
  const k = cle(email), maintenant = new Date().toISOString();
  const f = (await stock().get(k)) || { email: k, modules: [...MODULES_DEFAUT], premiereConnexion: maintenant, appareils: 0 };
  const premiere = !f.derniereConnexion;
  Object.assign(f, { nom: nom || f.nom || k, derniereConnexion: maintenant, appareils: (f.appareils || 0) + (nouvelAppareil ? 1 : 0) });
  await stock().setJSON(k, f);
  return { fiche: f, premiere };
}

/** Modifie les modules d'une personne (administration). Crée la fiche si besoin (accès préparé avant la 1re connexion). */
export async function changeModules(email, modules, par) {
  const k = cle(email);
  if (!/^[^@\s]+@[^@\s]+$/.test(k)) throw new Error("Adresse e-mail invalide.");
  const f = (await stock().get(k)) || { email: k, nom: k, premiereConnexion: null, derniereConnexion: null, appareils: 0 };
  f.modules = MODULES_IDS.filter((x) => (modules || []).includes(x));
  f.modifiePar = par; f.modifieLe = new Date().toISOString();
  await stock().setJSON(k, f);
  return f;
}

/* ---------------------------------------------------------- réglages */
// Réglages de l'administration, rangés dans le même registre sous une clé réservée.
// destinatairesInfo : e-mails d'information envoyés à chaque saisie. Liste vide ou absente = valeur par défaut.
// (L'alerte « nouvelle connexion » va aux administrateurs, variable ADMINS.)
const CLE_REGLAGES = "_reglages";
export async function reglages() {
  try { return (await stock().get(CLE_REGLAGES)) || {}; } catch { return {}; }
}
const adresses = (l) => [...new Set((Array.isArray(l) ? l : []).map(cle).filter(Boolean))];
export async function changeReglages(patch, par) {
  const r = await reglages();
  for (const k of ["destinatairesInfo"]) {
    if (!(k in patch)) continue;
    const l = adresses(patch[k]);
    const faux = l.find((a) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a));
    if (faux) throw new Error("Adresse e-mail invalide : " + faux);
    r[k] = l;
  }
  r.modifiePar = par; r.modifieLe = new Date().toISOString();
  await stock().setJSON(CLE_REGLAGES, r);
  return r;
}

export async function liste() {
  const { blobs } = await stock().list();
  const fiches = await Promise.all(blobs.filter((b) => !b.key.startsWith("_")).map((b) => stock().get(b.key)));
  return fiches.filter(Boolean).sort((a, b) => String(a.nom || a.email).localeCompare(String(b.nom || b.email), "fr"));
}
