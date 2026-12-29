// Recherches des modules de L'Application (lecture seule).
//   /api/recherche?type=chambres                  chambres des maisons ouvertes + séjours en cours et à venir
//   /api/recherche?type=occupations&q=...&quand=en-cours|prevues|toutes
//   /api/recherche?type=prospects&q=...
//   /api/recherche?type=devis&q=...
//   /api/recherche?type=seniors&q=...
import { autorise, configAuth, lisSession } from "../lib/session.js";
import { requete, lit, occupation, notion } from "../lib/notion-app.js";
import { estAnnulee, resumeDispo } from "../../app/regles.js";

const STATUTS_OUVERTS = ["1. RUN", "2. RAMP-UP", "3. PRE-OUVERTURE"];
const DS_MAISONS = "1fc70343-bf38-80c7-9835-000b6257ed39";
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
let cacheParc = null;

/** Chambres commercialisables avec leurs séjours en cours et à venir (cache 60 s). */
export async function parc() {
  if (cacheParc && Date.now() - cacheParc.t < 60000) return cacheParc.v;
  const [chambres, maisons, occs, prospects] = await Promise.all([
    requete("CHAMBRES", undefined, undefined, 1000),
    notion(`/data_sources/${DS_MAISONS}/query`, { page_size: 100 }).then((r) => r.results),
    requete("OCCUPATIONS", { or: [{ property: "Date Sortie", date: { is_empty: true } }, { property: "Date Sortie", date: { on_or_after: aujourdhui() } }] }, undefined, 2000),
    requete("PROSPECTS", { property: "Statut", select: { equals: "Actif" } }, undefined, 500).catch(() => []),
  ]);
  const prospectsParChambre = new Map();
  for (const p of prospects) for (const c of lit(p, "Chambres visées") || []) (prospectsParChambre.get(c) || prospectsParChambre.set(c, []).get(c)).push({ id: p.id, titre: lit(p, "Prospect") });
  const nomMaison = new Map(maisons.filter((m) => STATUTS_OUVERTS.includes(lit(m, "Statut"))).map((m) => [m.id, (lit(m, "Nom") || "").replace(/\s*\([AB]\)\s*$/i, "")]));
  const parChambre = new Map();
  for (const p of occs) {
    const o = occupation(p);
    if (!o.entree || estAnnulee(o)) continue;
    for (const c of o.chambres) (parChambre.get(c) || parChambre.set(c, []).get(c)).push(o);
  }
  const liste = [];
  for (const c of chambres) {
    if (lit(c, "Chambre Jeune")) continue;
    const maisonId = (lit(c, "🏠 Maisons Partagées") || [])[0];
    if (!nomMaison.has(maisonId)) continue;
    const ident = lit(c, "N° Ident.");
    const occupations = (parChambre.get(c.id) || []).sort((a, b) => a.entree.localeCompare(b.entree));
    liste.push({ id: c.id, ident, numero: lit(c, "N° CH.") || ident, maison: nomMaison.get(maisonId), maisonId, occupations, prospects: prospectsParChambre.get(c.id) || [], dispo: resumeDispo(occupations, aujourdhui()) });
  }
  liste.sort((a, b) => a.maison.localeCompare(b.maison, "fr") || a.ident.localeCompare(b.ident, "fr", { numeric: true }));
  cacheParc = { t: Date.now(), v: liste };
  return liste;
}
export const viderCacheParc = () => { cacheParc = null; };

const contient = (colonne, q) => ({ property: colonne, title: { contains: q } });

export default async (req) => {
  const c = configAuth();
  const u = c.active ? await lisSession(req, c) : null;
  // Lecture ouverte à quiconque a au moins un module de saisie.
  const module = (u && u.modules.find((m) => m !== "devis")) || "prospect";
  const acces = await autorise(req, module, c);
  if (!acces.ok) return acces.reponse;
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const q = (url.searchParams.get("q") || "").trim();
  try {
    if (type === "chambres") return Response.json({ resultats: await parc(), aujourdhui: aujourdhui() });
    if (type === "occupations-senior") {
      // Séjours en cours ou à venir d'une personne (sert à retrouver celui du conjoint).
      const id = url.searchParams.get("id") || "";
      const auj = aujourdhui();
      const chambres = new Map((await parc()).map((x) => [x.id, x]));
      const occs = (await requete("OCCUPATIONS", { property: "SENIORS", relation: { contains: id } })).map(occupation)
        .filter((o) => o.entree && !estAnnulee(o) && (!o.sortie || o.sortie > auj));
      return Response.json({ resultats: occs.map((o) => ({ ...o, chambre: chambres.get(o.chambres[0]) ? { id: o.chambres[0], ident: chambres.get(o.chambres[0]).ident, numero: chambres.get(o.chambres[0]).numero, maison: chambres.get(o.chambres[0]).maison } : null })) });
    }
    if (q.length < 2) return Response.json({ resultats: [] });

    if (type === "seniors") {
      const pages = await requete("SENIORS", contient("NOM Prénom", q), undefined, 15);
      return Response.json({ resultats: pages.map((p) => ({ id: p.id, url: p.url, titre: lit(p, "NOM Prénom"), detail: [lit(p, "Niveau AIDE"), lit(p, "Genre")].filter(Boolean).join(" · "), niveau: lit(p, "Niveau AIDE"), genre: lit(p, "Genre"), conjoint: (lit(p, "Conjoint") || [])[0] || null })) });
    }

    if (type === "occupations") {
      const quand = url.searchParams.get("quand") || "en-cours";
      const seniors = await requete("SENIORS", contient("NOM Prénom", q), undefined, 10);
      const chambres = new Map((await parc()).map((x) => [x.id, x]));
      const res = [];
      for (const s of seniors) {
        const occs = (await requete("OCCUPATIONS", { property: "SENIORS", relation: { contains: s.id } })).map(occupation).filter((o) => o.entree && !estAnnulee(o));
        const auj = aujourdhui();
        for (const o of occs) {
          const enCours = o.entree <= auj && (!o.sortie || o.sortie > auj);
          const prevue = o.entree > auj;
          if ((quand === "en-cours" && !enCours) || (quand === "prevues" && !prevue) || (quand === "actives" && !enCours && !prevue)) continue;
          const ch = chambres.get(o.chambres[0]);
          res.push({ ...o, senior: { id: s.id, nom: lit(s, "NOM Prénom"), niveau: lit(s, "Niveau AIDE"), conjoint: (lit(s, "Conjoint") || [])[0] || null },
            chambre: ch ? { id: ch.id, ident: ch.ident, numero: ch.numero, maison: ch.maison } : null,
            titre: `${lit(s, "NOM Prénom")} · ${ch ? ch.maison + ", " + ch.numero : "chambre ?"}`,
            detail: `${o.numero || ""} · ${o.type || "type ?"} · entrée ${o.entree.split("-").reverse().join("/")}${o.sortie ? " · sortie " + o.sortie.split("-").reverse().join("/") : ""}` });
        }
      }
      return Response.json({ resultats: res });
    }

    if (type === "prospects") {
      const pages = await requete("PROSPECTS", { and: [contient("Prospect", q), { property: "Statut", select: { equals: "Actif" } }] }, undefined, 15);
      return Response.json({ resultats: pages.map((p) => ({
        id: p.id, url: p.url, titre: lit(p, "Prospect"), nom: lit(p, "NOM"), prenom: lit(p, "Prénom(s)"),
        chambres: lit(p, "Chambres visées") || [], confiance: lit(p, "Confiance"), typeSejour: lit(p, "Type de séjour envisagé"),
        delai: lit(p, "Délai annoncé"), arrivee: lit(p, "Arrivée au plus tard"), duree: lit(p, "Durée"), sortie: lit(p, "Sortie estimée"),
        devis: lit(p, "Devis") || [], conjoint: (lit(p, "Conjoint") || [])[0] || null, commentaire: lit(p, "Commentaire"),
        detail: [lit(p, "Confiance"), lit(p, "Type de séjour envisagé"), lit(p, "Arrivée au plus tard") ? "au plus tard le " + lit(p, "Arrivée au plus tard").split("-").reverse().join("/") : ""].filter(Boolean).join(" · "),
      })) });
    }

    if (type === "devis") {
      // Base DEVIS de L'Application : toutes les données sont en colonnes.
      const pages = await requete("DEVIS", { property: "Nom", title: { contains: q } }, [{ timestamp: "created_time", direction: "descending" }], 15);
      const chambres = new Map((await parc()).map((x) => [x.id, x]));
      return Response.json({ resultats: pages.map((p) => {
        const ch = chambres.get((lit(p, "Chambre") || [])[0]) || null;
        const cree = (p.created_time || "").slice(0, 10);
        return { id: p.id, url: p.url, titre: lit(p, "Nom"), numero: lit(p, "N° devis"), cree, statut: lit(p, "Statut"), niveau: lit(p, "Niveau d'aide"),
          typeSejour: lit(p, "Type de séjour"), configuration: lit(p, "Configuration"), entree: lit(p, "Entrée"), sortie: lit(p, "Sortie"),
          chambre: ch ? { id: ch.id, ident: ch.ident, numero: ch.numero, maison: ch.maison } : null,
          detail: [cree.split("-").reverse().join("/"), lit(p, "Statut"), ch ? ch.maison + ", " + ch.numero : "", lit(p, "Niveau d'aide")].filter(Boolean).join(" · ") };
      }) });
    }
    return Response.json({ erreur: "Type de recherche inconnu" }, { status: 400 });
  } catch (e) {
    return Response.json({ erreur: e.message }, { status: 502 });
  }
};

export const config = { path: "/api/recherche" };
