// Recherches des modules de L'Application (lecture seule).
//   /api/recherche?type=chambres                  chambres des maisons ouvertes + séjours en cours et à venir
//   /api/recherche?type=occupations&q=...&quand=en-cours|prevues|toutes
//   /api/recherche?type=prospects&q=...
//   /api/recherche?type=devis&q=...
//   /api/recherche?type=seniors&q=...
import { autorise, configAuth, lisSession } from "../lib/session.js";
import { requete, lit, occupation, notion, DS, COLONNES_OCC } from "../lib/notion-app.js";
import { getStore } from "@netlify/blobs";
import { estAnnulee, resumeDispo } from "../../app/regles.js";

const STATUTS_OUVERTS = ["1. RUN", "2. RAMP-UP", "3. PRE-OUVERTURE"];
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
let cacheParc = null;
const FRAIS = 60 * 1000; // en dessous : servi tel quel
const PERIME = 15 * 60 * 1000; // au-delà : recalculé avant de répondre
let magasin;
function stock() {
  if (process.env.NOTION_DS_CHAMBRES) return null; // bac à sable et tests : pas de cache partagé
  try { return (magasin ||= getStore({ name: "cache-parc", consistency: "strong" })); } catch { return null; }
}
const cle = () => "parc-" + DS.CHAMBRES;

/** Calcul complet : chambres commercialisables avec leurs séjours en cours et à venir et les prospects actifs. */
async function calculeParc() {
  const [chambres, maisons, occs, prospects] = await Promise.all([
    requete("CHAMBRES", undefined, undefined, 1000, ["N° Ident.", "N° CH.", "Chambre Jeune", "🏠 Maisons Partagées"]),
    requete("MAISONS", undefined, undefined, 200, ["Nom", "Statut"]),
    requete("OCCUPATIONS", { or: [{ property: "Date Sortie", date: { is_empty: true } }, { property: "Date Sortie", date: { on_or_after: aujourdhui() } }] }, undefined, 2000, COLONNES_OCC),
    requete("PROSPECTS", { property: "Statut", select: { equals: "Actif" } }, undefined, 500, ["Prospect", "Chambres visées"]).catch(() => []),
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
    const occupations = (parChambre.get(c.id) || []).sort((x, y) => x.entree.localeCompare(y.entree));
    liste.push({ id: c.id, ident, numero: lit(c, "N° CH.") || ident, maison: nomMaison.get(maisonId), maisonId, occupations, prospects: prospectsParChambre.get(c.id) || [], dispo: resumeDispo(occupations, aujourdhui()) });
  }
  liste.sort((x, y) => x.maison.localeCompare(y.maison, "fr") || x.ident.localeCompare(y.ident, "fr", { numeric: true }));
  return liste;
}

/**
 * Parc des chambres, deux niveaux de cache : mémoire de l'instance (60 s), puis copie partagée (Netlify Blobs).
 * Copie de moins de 15 min : servie tout de suite et rafraîchie en arrière-plan. Le contrôle de disponibilité
 * fait au moment d'enregistrer relit toujours Notion : un affichage en léger retard ne peut pas créer de doublon.
 */
export async function parc(ctx) {
  if (cacheParc && Date.now() - cacheParc.t < FRAIS) return cacheParc.v;
  const s = stock();
  const rafraichit = async () => {
    const v = await calculeParc();
    cacheParc = { t: Date.now(), v };
    if (s) await s.setJSON(cle(), cacheParc).catch(() => {});
    return v;
  };
  if (s) {
    const copie = await s.get(cle(), { type: "json" }).catch(() => null);
    if (copie && copie.t && Date.now() - copie.t < PERIME) {
      cacheParc = copie;
      if (Date.now() - copie.t >= FRAIS) {
        const p = rafraichit().catch(() => {});
        if (ctx && ctx.waitUntil) ctx.waitUntil(p);
      }
      return copie.v;
    }
  }
  return rafraichit();
}
/** Après une saisie : le parc est recalculé à la prochaine lecture. */
export async function viderCacheParc() {
  cacheParc = null;
  const s = stock();
  if (s) await s.delete(cle()).catch(() => {});
}

const contient = (colonne, q) => ({ property: colonne, title: { contains: q } });

export default async (req, ctx) => {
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
    if (type === "chambres") return Response.json({ resultats: await parc(ctx), aujourdhui: aujourdhui() });
    if (type === "occupations-senior") {
      // Séjours en cours ou à venir d'une personne (sert à retrouver celui du conjoint).
      const id = url.searchParams.get("id") || "";
      const auj = aujourdhui();
      const chambres = new Map((await parc(ctx)).map((x) => [x.id, x]));
      const occs = (await requete("OCCUPATIONS", { property: "SENIORS", relation: { contains: id } }, undefined, 200, COLONNES_OCC)).map(occupation)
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
      const [seniors, leParc] = await Promise.all([requete("SENIORS", contient("NOM Prénom", q), undefined, 10, ["NOM Prénom", "Niveau AIDE", "Conjoint"]), parc(ctx)]);
      const chambres = new Map(leParc.map((x) => [x.id, x]));
      const res = [];
      // Séjours de toutes les personnes trouvées en une seule requête allégée (Notion limite le nombre d'appels par seconde).
      const toutes = seniors.length ? (await requete("OCCUPATIONS", { or: seniors.map((s) => ({ property: "SENIORS", relation: { contains: s.id } })) }, undefined, 500, COLONNES_OCC)).map(occupation) : [];
      for (const s of seniors) {
        const occs = toutes.filter((o) => o.seniors.includes(s.id) && o.entree && !estAnnulee(o));
        const auj = aujourdhui();
        // Un séjour clos par un transfert déjà enregistré est remplacé par le séjour qui lui succède (même personne, entrée = date du transfert) :
        // c'est sur ce séjour-là qu'on enregistre un départ, un nouveau transfert ou une prolongation.
        const suivant = (o) => /^Transfert/.test(o.raisons || "") && o.sortie ? occs.find((x) => x.id !== o.id && x.entree === o.sortie) : null;
        const vus = new Set();
        for (const brut of occs) {
          const succ = suivant(brut);
          const o = succ || brut;
          const enCours = (brut.entree <= auj && (!brut.sortie || brut.sortie > auj)) || (succ && o.entree <= auj && (!o.sortie || o.sortie > auj));
          const prevue = o.entree > auj && !succ;
          if ((quand === "en-cours" && !enCours) || (quand === "prevues" && !prevue) || (quand === "actives" && !enCours && !(o.entree > auj))) continue;
          if (vus.has(o.id)) continue;
          vus.add(o.id);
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
      // Niveau d'aide du devis relié (le prospect n'en a pas) : il pré-remplit l'arrivée.
      const niveaux = new Map(await Promise.all([...new Set(pages.map((p) => (lit(p, "Devis") || [])[0]).filter(Boolean))]
        .map(async (id) => { try { return [id, lit(await notion(`/pages/${id}`), "Niveau d'aide")]; } catch { return [id, null]; } })));
      return Response.json({ resultats: pages.map((p) => ({
        niveauDevis: niveaux.get((lit(p, "Devis") || [])[0]) || null,
        id: p.id, url: p.url, titre: lit(p, "Prospect"), nom: lit(p, "NOM"), prenom: lit(p, "Prénom(s)"),
        chambres: lit(p, "Chambres visées") || [], confiance: lit(p, "Confiance"), typeSejour: lit(p, "Type de séjour envisagé"),
        delai: lit(p, "Délai annoncé"), arrivee: lit(p, "Arrivée au plus tard"), duree: lit(p, "Durée"), sortie: lit(p, "Sortie estimée"),
        devis: lit(p, "Devis") || [], conjoint: (lit(p, "Conjoint") || [])[0] || null, commentaire: lit(p, "Commentaire"),
        detail: [lit(p, "Confiance"), lit(p, "Type de séjour envisagé"), lit(p, "Arrivée au plus tard") ? "au plus tard le " + lit(p, "Arrivée au plus tard").split("-").reverse().join("/") : ""].filter(Boolean).join(" · "),
      })) });
    }

    if (type === "devis") {
      // Base DEVIS de L'Application d'abord, puis l'ancienne base DEVIS / SIMULATIONS (lecture seule).
      const tri = [{ timestamp: "created_time", direction: "descending" }];
      const [pages, anciens, leParc] = await Promise.all([
        requete("DEVIS", { property: "Nom", title: { contains: q } }, tri, 15),
        DS.DEVIS_ANCIEN === "aucune" ? [] : requete("DEVIS_ANCIEN", { property: "title", title: { contains: q } }, tri, 10).catch(() => []),
        parc(ctx),
      ]);
      const chambres = new Map(leParc.map((x) => [x.id, x]));
      const resume = (ch) => (ch ? { id: ch.id, ident: ch.ident, numero: ch.numero, maison: ch.maison } : null);
      const jour = (p) => (p.created_time || "").slice(0, 10);
      const dateFr = (iso) => (iso || "").split("-").reverse().join("/");
      // Aperçu dans la liste : où (maison, chambre), quel accompagnement, puis statut et date.
      const apercu = (ch, ch2, maison, chambreTexte, niveau, niveau2, statut, cree, ancien) => [
        ancien ? "Ancien devis" : "",
        ch ? ch.maison + ", " + ch.numero + (ch2 ? " + " + ch2.numero : "") : [maison, chambreTexte].filter(Boolean).join(", "),
        [niveau, niveau2].filter(Boolean).join(" / "), statut, dateFr(cree)].filter(Boolean).join(" · ");
      const nouveaux = pages.map((p) => {
        const ch = chambres.get((lit(p, "Chambre") || [])[0]) || null, ch2 = chambres.get((lit(p, "Chambre 2") || [])[0]) || null, cree = jour(p);
        return { id: p.id, url: p.url, titre: lit(p, "Nom"), numero: lit(p, "N° devis"), cree, statut: lit(p, "Statut"),
          niveau: lit(p, "Niveau d'aide"), niveau2: lit(p, "Niveau d'aide personne 2"),
          typeSejour: lit(p, "Type de séjour"), configuration: lit(p, "Configuration"), entree: lit(p, "Entrée"), sortie: lit(p, "Sortie"),
          chambre: resume(ch), chambre2: resume(ch2), ancien: false,
          detail: apercu(ch, ch2, "", "", lit(p, "Niveau d'aide"), lit(p, "Niveau d'aide personne 2"), lit(p, "Statut"), cree, false) };
      });
      // Ancienne base : la chambre est une simple liste (« CHAMBRE 4 ») et la maison une relation ;
      // on retrouve la fiche CHAMBRES quand c'est sans ambiguïté, pour pouvoir pré-remplir.
      const norme = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();
      const nomMaison = new Map(leParc.map((c) => [c.maisonId, c.maison]));
      const vieux = anciens.map((p) => {
        const maisonId = (lit(p, "🏠 Projets immobiliers - HP") || [])[0], texte = lit(p, "Chambre");
        let ch = chambres.get((lit(p, "Chambre (fiche)") || [])[0]) || null;
        if (!ch && maisonId && texte) {
          const cand = leParc.filter((c) => c.maisonId === maisonId && (norme(c.numero) === norme(texte) || norme(c.numero).startsWith(norme(texte) + " ")));
          if (cand.length === 1) ch = cand[0];
        }
        const cree = jour(p);
        return { id: p.id, url: p.url, titre: (lit(p, "") || "").trim(), numero: null, cree, statut: lit(p, "Statut du devis"), niveau: lit(p, "AIDE"), niveau2: null,
          typeSejour: lit(p, "Type de séjour"), configuration: lit(p, "Configuration"), entree: null, sortie: null,
          chambre: resume(ch), chambre2: null, ancien: true,
          detail: apercu(ch, null, nomMaison.get(maisonId) || "", texte, lit(p, "AIDE"), null, lit(p, "Statut du devis"), cree, true) };
      }).filter((r) => r.titre);
      return Response.json({ resultats: [...nouveaux, ...vieux] });
    }
    return Response.json({ erreur: "Type de recherche inconnu" }, { status: 400 });
  } catch (e) {
    return Response.json({ erreur: e.message }, { status: 502 });
  }
};

export const config = { path: "/api/recherche" };
