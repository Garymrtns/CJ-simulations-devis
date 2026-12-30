// Retours des utilisateurs sur L'Application (erreurs, améliorations, questions).
// Historique conservé dans Netlify Blobs (magasin « retours-application ») : une entrée par retour, clé = numéro.
// Aucune donnée n'est écrite dans Notion.
import { getStore } from "@netlify/blobs";

export const TYPES_RETOUR = ["Erreur à corriger", "Amélioration", "Question"];
export const STATUTS_RETOUR = ["Nouveau", "En cours", "Fait", "Écarté"];
export const ZONES_RETOUR = ["Général", "Accueil", "Devis", "Prospect chaud", "Arrivée", "Modifier une arrivée", "Transfert", "Séjour / prolongation", "Départ", "Annulation", "Administration", "Notion"];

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
    const s = getStore({ name: "retours-application", consistency: "strong" });
    magasin = { get: (k) => s.get(k, { type: "json" }), setJSON: (k, v) => s.setJSON(k, v), list: () => s.list() };
  }
  return magasin;
}

const numeroDe = (n) => "RET-" + String(n).padStart(3, "0");

/** Tous les retours, les plus récents d'abord. */
export async function listeRetours() {
  const { blobs } = await stock().list();
  const tous = await Promise.all(blobs.filter((b) => b.key.startsWith("RET-")).map((b) => stock().get(b.key)));
  return tous.filter(Boolean).sort((a, b) => b.cree.localeCompare(a.cree));
}

/** Contrôle d'un nouveau retour : renvoie la liste des erreurs. */
export function controleRetour(r) {
  const e = [];
  if (!TYPES_RETOUR.includes(r.type)) e.push("Type de retour à choisir.");
  if (!ZONES_RETOUR.includes(r.zone)) e.push("Partie de L'Application concernée à choisir.");
  const t = String(r.texte || "").trim();
  if (t.length < 10) e.push("Décrivez le retour en quelques mots (10 caractères au moins).");
  if (t.length > 4000) e.push("Texte trop long (4 000 caractères au plus).");
  return e;
}

/** Enregistre un nouveau retour et renvoie la fiche (avec son numéro RET-001…). */
export async function ajouteRetour(r, auteur) {
  const existants = await listeRetours();
  const max = existants.reduce((m, x) => Math.max(m, Number(String(x.numero).slice(4)) || 0), 0);
  const fiche = {
    numero: numeroDe(max + 1), cree: new Date().toISOString(),
    type: r.type, zone: r.zone, texte: String(r.texte).trim(), bloquant: Boolean(r.bloquant) && r.type === "Erreur à corriger",
    page: String(r.page || "").slice(0, 200), appareil: String(r.appareil || "").slice(0, 200),
    auteur: { nom: auteur.nom || "", email: auteur.email || "" },
    statut: "Nouveau", historique: [{ quand: new Date().toISOString(), statut: "Nouveau", par: auteur.email || "" }],
  };
  await stock().setJSON(fiche.numero, fiche);
  return fiche;
}

/** Change le statut (et la réponse éventuelle) d'un retour. Réservé aux administrateurs. */
export async function changeStatut(numero, statut, reponse, par) {
  const f = await stock().get(numero);
  if (!f) throw new Error("Retour introuvable : " + numero);
  if (!STATUTS_RETOUR.includes(statut)) throw new Error("Statut inconnu.");
  f.statut = statut;
  if (reponse != null) f.reponse = String(reponse).trim().slice(0, 2000);
  f.historique = [...(f.historique || []), { quand: new Date().toISOString(), statut, par }];
  await stock().setJSON(numero, f);
  return f;
}

/** Note le résultat de l'e-mail aux administrateurs sur la fiche du retour. */
export async function noteEnvoi(numero, res) {
  const f = await stock().get(numero);
  if (!f) return;
  f.email = { envoye: Boolean(res && res.envoye), motif: (res && res.motif) || null };
  await stock().setJSON(numero, f);
}
