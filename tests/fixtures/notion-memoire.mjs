// Notion simulé en mémoire, avec des colocataires fictifs : tests du module Absence et démonstration.
// Ne lit jamais Notion. Date du jour fixée au 1er janvier 2027 par les appelants qui en ont besoin.
Object.assign(process.env, { AUTH_CLIENT_ID: "app", AUTH_CLIENT_SECRET: "s", SESSION_SECRET: "cle-test", M365_TENANT_ID: "t", NOTION_TOKEN: "x", ADMINS: "admin@exemple.fr", AUTH_DOMAINE: "exemple.fr",
  NOTIF_ACTIVE: "non", NOTION_DS_ABSENCES: "ds-absences", NOTION_DS_AJUSTEMENTS: "ds-ajustements", NOTION_DS_CHAMBRES: "ds-chambres", REMISES_DEBUT: "2026-12" });
const { DS, COLONNES, _remplaceClient } = await import("../../netlify/lib/notion-app.js");
const { _stockageMemoire } = await import("../../netlify/lib/acces.js");
const { cookieSession, configAuth } = await import("../../netlify/lib/session.js");
const { default: saisie } = await import("../../netlify/functions/saisie.js");
const { default: remises } = await import("../../netlify/functions/remises.js");
const { default: recherche, viderCacheParc } = await import("../../netlify/functions/recherche.js");

const OPTIONS = { Motif: ["Hospitalisation", "Week-end famille", "Vacances", "Autre"], "Régime": ["Nouvelles règles", "Anciennes règles"], "Statut saisie": ["À traiter", "Traitée", "Bloquée"] };
const STATUTS = { ABSENCES: ["En cours", "Terminée", "Annulée"], AJUSTEMENTS: ["À valider", "Validé", "Saisi dans XIMI"] };
const T = (t) => ({ title: [{ text: { content: t } }] }), X = (t) => ({ rich_text: [{ text: { content: t } }] }), L = (...ids) => ({ relation: ids.map((id) => ({ id })) }), D = (d) => ({ date: d ? { start: d } : null }), N = (n) => ({ number: n }), S = (s) => ({ select: { name: s } });
const val = (p) => (p.title ? { type: "title", title: p.title.map((x) => ({ plain_text: x.text.content })) } : p.rich_text ? { type: "rich_text", rich_text: p.rich_text.map((x) => ({ plain_text: x.text.content })) }
  : "date" in p ? { type: "date", date: p.date } : "select" in p ? { type: "select", select: p.select } : "checkbox" in p ? { type: "checkbox", checkbox: p.checkbox }
  : p.relation ? { type: "relation", relation: p.relation } : "number" in p ? { type: "number", number: p.number } : p);
function passe(p, f) {
  if (!f) return true;
  if (f.or) return f.or.some((x) => passe(p, x));
  if (f.and) return f.and.every((x) => passe(p, x));
  const v = p.properties[f.property];
  if (f.relation) return !!v && v.relation.some((r) => r.id === f.relation.contains);
  if (f.title) return !!v && v.title.map((x) => x.plain_text).join("").toLowerCase().includes(f.title.contains.toLowerCase());
  if (f.select) return !!v && !!v.select && v.select.name === f.select.equals;
  if (f.date) { const d = v && v.date && v.date.start; return f.date.is_empty ? !d : !!d && d >= f.date.on_or_after; }
  throw new Error("filtre non simulé " + JSON.stringify(f));
}

export async function monteDemo() {
  _stockageMemoire(); await viderCacheParc();
  const pages = {}, mails = []; let n = 0;
  const nomBase = (id) => Object.keys(DS).find((k) => DS[k] === id);
  const cree = (b, props) => { const id = "p" + ++n, properties = {}; for (const [k, v] of Object.entries(props)) properties[k] = val(v);
    if (b === "SAISIES") properties["N° saisie"] = { type: "unique_id", unique_id: { number: n } };
    pages[id] = { id, url: "https://www.notion.so/" + id, _base: b, created_time: new Date(1798000000000 + n * 1000).toISOString(), properties }; return pages[id]; };
  _remplaceClient(async (url, init) => {
    const u = new URL(url), corps = init.body ? JSON.parse(init.body) : null; let m;
    if ((m = u.pathname.match(/^\/v1\/data_sources\/([^/]+)$/))) { const b = nomBase(m[1]), props = {}; for (const c of [...(COLONNES[b] || []), "N° CH.", "N° Ident.", "Anciennes règles absence"]) { const o = c === "Statut" ? STATUTS[b] : OPTIONS[c]; props[c] = { id: c, type: "x", ...(o ? { type: "select", select: { options: o.map((name) => ({ name })) } } : {}) }; } return Response.json({ properties: props }); }
    if ((m = u.pathname.match(/^\/v1\/data_sources\/([^/]+)\/query$/))) return Response.json({ results: structuredClone(Object.values(pages).filter((p) => p._base === nomBase(m[1]) && passe(p, corps.filter))), has_more: false });
    if (u.pathname === "/v1/pages") return Response.json(cree(nomBase(corps.parent.data_source_id), corps.properties));
    if ((m = u.pathname.match(/^\/v1\/pages\/([^/]+)$/))) { if (init.method === "PATCH") for (const [k, v] of Object.entries(corps.properties)) pages[m[1]].properties[k] = val(v); return Response.json(pages[m[1]]); }
    return new Response("{}", { status: 404 });
  });
  const ids = {};
  const maisons = ["TEST Rueil-Malmaison", "TEST Colombes"].map((x) => cree("MAISONS", { Nom: T(x), Statut: S("1. RUN") }));
  const sejour = (cle, nom, maison, num, entree, services, courses, plus = {}) => {
    const c = cree("CHAMBRES", { "N° Ident.": T(`TEST-${maison}-${num}`), "N° CH.": X("Chambre " + num), "🏠 Maisons Partagées": L(maisons[maison].id) });
    c.properties.Maison = { type: "formula", formula: { type: "string", string: ["TEST Rueil-Malmaison", "TEST Colombes"][maison] } };
    const s = cree("SENIORS", { "NOM Prénom": T(nom), "Niveau AIDE": S("AIDE 1"), "Anciennes règles absence": { checkbox: cle === "bernard" } });
    ids[cle] = cree("OCCUPATIONS", { "N° OCC": T("OCC-9" + String(n).padStart(3, "0")), SENIORS: L(s.id), CHAMBRES: L(c.id), "Type Séjour": S("PERMANENT"), "Date Entrée": D(entree), "Date Sortie": D(null), "Raisons de sortie": X(""), "Services appliqués": N(services), "Courses appliquées": N(courses), ...plus }).id;
  };
  sejour("martin", "TEST MARTIN Jeanne", 0, 2, "2026-09-15", 2171, 320);
  sejour("petit", "TEST PETIT Simone", 0, 4, "2026-10-01", 1850, 320);
  sejour("bernard", "TEST BERNARD Lucie", 0, 5, "2025-04-01", 1990, 270);
  sejour("dupont", "TEST DUPONT Jeanne", 1, 1, "2026-08-20", 2171, 320);
  sejour("moreau", "TEST MOREAU Andrée", 1, 3, "2026-11-05", 1850, null);
  sejour("garnier", "TEST GARNIER Paul", 1, 6, "2026-12-11", 2171, 320);
  const absence = (cle, motif, depart, retour) => { const o = pages[ids[cle]]; cree("ABSENCES", { Absence: T(`${pages[o.properties.SENIORS.relation[0].id].properties["NOM Prénom"].title[0].plain_text} · ${depart.split("-").reverse().join("/")}`), OCCUPATION: L(o.id), SENIORS: o.properties.SENIORS, Motif: S(motif), "Jour de départ": D(depart), "Jour de retour": D(retour), Statut: S(retour ? "Terminée" : "En cours"), Commentaire: X(""), "Saisi par": X("Démo") }); };
  absence("petit", "Vacances", "2026-12-22", "2026-12-28"); // 5 jours pleins
  absence("bernard", "Hospitalisation", "2026-12-02", "2026-12-23"); // 20 jours pleins, anciennes règles
  absence("dupont", "Hospitalisation", "2026-12-10", null); // retour inconnu
  absence("moreau", "Week-end famille", "2026-12-18", "2026-12-24"); // forfait courses manquant
  absence("garnier", "Vacances", "2026-12-24", "2026-12-27"); // 2 jours : rien
  const entetes = (email) => ({ cookie: cookieSession({ email, nom: "Camille DÉMO" }, configAuth()).split(";")[0], "content-type": "application/json" });
  const va = (chemin, init) => { const r = new Request("https://demo.test" + chemin, init); return chemin.startsWith("/api/saisie/") ? saisie(r) : chemin.startsWith("/api/remises") ? remises(r) : recherche(r); };
  return { pages, mails, ids, depart: { absences: 5 }, base: (b) => Object.values(pages).filter((p) => p._base === b),
    get: (c, email = "admin@exemple.fr") => va(c, { headers: entetes(email) }), post: (c, corps, email = "admin@exemple.fr") => va(c, { method: "POST", headers: entetes(email), body: JSON.stringify(corps) }) };
}
