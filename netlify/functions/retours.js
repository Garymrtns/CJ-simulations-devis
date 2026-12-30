// Retours sur L'Application (toute personne connectée).
//   GET  /api/retours                           ses propres retours (tous les retours pour un administrateur)
//   POST /api/retours {type, zone, texte, bloquant, page, appareil}   nouveau retour : enregistré, puis e-mail aux administrateurs
//   POST /api/retours {numero, statut, reponse}  suivi d'un retour (administrateurs)
import { configAuth, lisSession } from "../lib/session.js";
import { admins } from "../lib/acces.js";
import { envoieNotification } from "../lib/notifications.js";
import { listeRetours, ajouteRetour, changeStatut, noteEnvoi, controleRetour, TYPES_RETOUR, ZONES_RETOUR, STATUTS_RETOUR } from "../lib/retours.js";

export default async (req) => {
  const c = configAuth();
  const u = c.active ? await lisSession(req, c) : null;
  if (!u) return Response.json({ erreur: "Connexion nécessaire", connexion: "m365" }, { status: 401 });
  try {
    if (req.method === "GET") {
      const tous = await listeRetours();
      const moi = u.email.toLowerCase();
      return Response.json({ admin: u.admin, types: TYPES_RETOUR, zones: ZONES_RETOUR, statuts: STATUTS_RETOUR,
        retours: u.admin ? tous : tous.filter((r) => (r.auteur.email || "").toLowerCase() === moi) }, { headers: { "cache-control": "no-store" } });
    }
    if (req.method !== "POST") return Response.json({ erreur: "Méthode non autorisée" }, { status: 405 });
    const corps = await req.json();

    if (corps.numero) {
      if (!u.admin) return Response.json({ erreur: "Réservé à l'administrateur." }, { status: 403 });
      return Response.json({ ok: true, retour: await changeStatut(corps.numero, corps.statut, corps.reponse, u.email) });
    }

    const erreurs = controleRetour(corps);
    if (erreurs.length) return Response.json({ erreur: erreurs.join(" "), erreurs }, { status: 422 });
    const r = await ajouteRetour(corps, u);
    const destinataires = admins();
    const envoi = envoieNotification({
      type: "retour",
      titre: `${r.type}${r.bloquant ? " (bloquant)" : ""} · ${r.zone}`,
      objet: [r.type + (r.bloquant ? " (bloquant)" : ""), r.numero, r.zone, u.nom || u.email],
      auteur: { nom: u.nom, email: u.email }, quand: r.cree,
      lignes: [{ champ: "Numéro", valeur: r.numero }, { champ: "Type", valeur: r.type + (r.bloquant ? " · bloque le travail" : "") },
        { champ: "Partie concernée", valeur: r.zone }, { champ: "Envoyé par", valeur: `${u.nom || ""} (${u.email})` },
        { champ: "Retour", valeur: r.texte }, ...(r.page ? [{ champ: "Page", valeur: r.page }] : []), ...(r.appareil ? [{ champ: "Appareil", valeur: r.appareil }] : [])],
      aSavoir: ["L'historique et le suivi des retours sont dans L'Application, rubrique « Signaler / proposer »."],
      liens: [{ libelle: "Voir les retours", url: new URL(req.url).origin + "/retour.html" }],
      pied: "Retour envoyé depuis L'Application Chez Jeannette. « Répondre » écrit à la personne qui l'a envoyé.",
    }, { destinataires });
    // On attend l'envoi (2 à 3 secondes) pour dire à la personne si l'e-mail est bien parti ; le retour est enregistré dans tous les cas.
    const res = await envoi;
    await noteEnvoi(r.numero, res);
    return Response.json({ ok: true, retour: { ...r, email: res } });
  } catch (e) {
    return Response.json({ erreur: e.message }, { status: 400 });
  }
};

export const config = { path: "/api/retours" };
