// Connexion Microsoft 365 de L'Application.
//   /api/auth/connexion?retour=/page  redirige vers Microsoft
//   /api/auth/retour                  retour de Microsoft, crée la session
//   /api/auth/moi                     qui est connecté, quels modules
//   /api/auth/sortie                  déconnexion
import { configAuth, debutConnexion, finConnexion, lisSession, cookieSortie, MODULES } from "../lib/session.js";

export default async (req) => {
  const c = configAuth();
  const action = new URL(req.url).pathname.split("/").pop();
  // Modules encore marqués « EN TEST » à l'écran : tous sauf ceux déclarés stables.
  const stables = String(process.env.MODULES_STABLES || "devis").split(",").map((x) => x.trim());

  if (action === "moi") {
    if (!c.active) return Response.json({ mode: "cle", modules: MODULES.filter((m) => m.id === "devis") }, { headers: { "cache-control": "no-store" } });
    const u = await lisSession(req, c);
    if (!u) return Response.json({ mode: "m365", connecte: false }, { status: 401, headers: { "cache-control": "no-store" } });
    return Response.json({ mode: "m365", connecte: true, email: u.email, nom: u.nom,
      admin: u.admin,
      modules: MODULES.filter((m) => u.modules.includes(m.id)).map((m) => ({ ...m, enTest: !stables.includes(m.id) })) },
      { headers: { "cache-control": "no-store" } });
  }
  if (action === "sortie") return new Response(null, { status: 302, headers: { location: "/connexion.html", "set-cookie": cookieSortie() } });
  if (!c.active) return Response.json({ erreur: "Connexion Microsoft 365 pas encore configurée" }, { status: 503 });
  if (action === "connexion") return debutConnexion(req, c);
  if (action === "retour") return finConnexion(req, c);
  return new Response("Introuvable", { status: 404 });
};

export const config = { path: "/api/auth/*" };
