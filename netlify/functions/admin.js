// Administration de L'Application (administrateurs seulement, variable ADMINS).
//   GET  /api/admin/utilisateurs              registre : personnes connectées ou préparées, modules, connexions
//   POST /api/admin/utilisateurs {email, modules}   ouvre ou ferme des modules à une personne
import { autorise } from "../lib/session.js";
import { liste, changeModules, admins, MODULES_IDS, MODULES_DEFAUT } from "../lib/acces.js";

export default async (req) => {
  const acces = await autorise(req, "admin");
  if (!acces.ok) return acces.reponse;
  try {
    if (req.method === "GET") {
      const fiches = await liste();
      const adm = admins();
      return Response.json({
        modules: MODULES_IDS, defaut: MODULES_DEFAUT,
        utilisateurs: fiches.map((f) => ({ ...f, admin: adm.includes(f.email) })),
      }, { headers: { "cache-control": "no-store" } });
    }
    if (req.method === "POST") {
      const { email, modules } = await req.json();
      if (admins().includes(String(email || "").toLowerCase())) return Response.json({ erreur: "Un administrateur a toujours tous les modules." }, { status: 422 });
      const f = await changeModules(email, modules, acces.utilisateur.email);
      return Response.json({ ok: true, utilisateur: f });
    }
    return Response.json({ erreur: "Méthode non autorisée" }, { status: 405 });
  } catch (e) {
    return Response.json({ erreur: e.message }, { status: 400 });
  }
};

export const config = { path: "/api/admin/utilisateurs" };
