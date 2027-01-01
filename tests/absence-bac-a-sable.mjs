// Module Absence contre le VRAI Notion, dans le bac à sable (bases « TEST APP · … »), avec le jeton de test.
// Crée des colocataires fictifs « DÉMO … », joue le parcours complet, relit Notion, puis LAISSE les fiches en place
// pour qu'on puisse les regarder. Au passage suivant, les fiches « DÉMO » du bac à sable sont mises à la corbeille d'abord.
const BASES = { SENIORS: "44570343-bf38-81d6-b973-000bd071f0bc", OCCUPATIONS: "44570343-bf38-81ff-9761-000b7882e3dc", CHAMBRES: "44570343-bf38-811b-88c3-000b5ee914fa",
  PROSPECTS: "44570343-bf38-81f9-abf8-000b4f5ae1f6", SAISIES: "44570343-bf38-81c2-b61d-000b9ed925dc", DEVIS: "44570343-bf38-811b-9c7f-000be658e81e", MAISONS: "44570343-bf38-8102-b772-000b50e30f20",
  ABSENCES: "44870343-bf38-8106-91c8-000bcb8d2f9a", AJUSTEMENTS: "44870343-bf38-81fb-b442-000ba81ba42e" };
const TITRES = { AJUSTEMENTS: "Ajustement", ABSENCES: "Absence", SAISIES: "Saisie", OCCUPATIONS: "N° OCC", SENIORS: "NOM Prénom", CHAMBRES: "N° Ident.", MAISONS: "Nom" };
for (const [k, v] of Object.entries(BASES)) process.env["NOTION_DS_" + k] = v;
const A = await import("../app/remises.js");
const mois = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 7), avant = A.decaleMois(mois, -1), suivant = A.decaleMois(mois, 1);
const j = (n) => `${avant}-${String(n).padStart(2, "0")}`;
Object.assign(process.env, { NOTION_DS_DEVIS_ANCIEN: "aucune", NOTION_TOKEN: process.env.NOTION_TEST_TOKEN || "", NOTIF_ACTIVE: "non", AUTH_CLIENT_ID: "test", AUTH_CLIENT_SECRET: "test", SESSION_SECRET: "bac-" + Date.now(),
  M365_TENANT_ID: "test", ADMINS: "testeur@exemple.fr", AUTH_DOMAINE: "exemple.fr", REMISES_DEBUT: avant });
if (!process.env.NOTION_TOKEN) { console.error("Jeton de test absent (secret NOTION_TEST_TOKEN)."); process.exit(1); }
const { _stockageMemoire } = await import("../netlify/lib/acces.js"); _stockageMemoire();
const { cookieSession, configAuth } = await import("../netlify/lib/session.js");
const { notion, requete, lit } = await import("../netlify/lib/notion-app.js");
const { default: saisie } = await import("../netlify/functions/saisie.js");
const { default: remises } = await import("../netlify/functions/remises.js");
const entetes = { cookie: cookieSession({ email: "testeur@exemple.fr", nom: "Testeur bac à sable" }, configAuth()).split(";")[0], "content-type": "application/json" };
const appel = async (fn, chemin, corps) => { const t = Date.now(), r = await fn(new Request("https://bac.test" + chemin, corps ? { method: "POST", headers: entetes, body: JSON.stringify(corps) } : { headers: entetes })); return { statut: r.status, ms: Date.now() - t, ...(await r.json()) }; };
const egal = (a, b, quoi) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${quoi} : attendu ${JSON.stringify(b)}, obtenu ${JSON.stringify(a)}`); console.log("OK  " + quoi); };
const cree = (base, properties) => notion("/pages", { parent: { type: "data_source_id", data_source_id: BASES[base] }, properties });
const T = (t) => ({ title: [{ text: { content: t } }] }), L = (...ids) => ({ relation: ids.map((id) => ({ id })) }), D = (d) => ({ date: { start: d } }), S = (name) => ({ select: { name } });

for (const [b, titre] of Object.entries(TITRES)) for (const p of await requete(b, { property: titre, title: { contains: "DÉMO" } })) await notion(`/pages/${p.id}`, { in_trash: true }, "PATCH");

const maisons = []; for (const n of ["DÉMO Rueil-Malmaison", "DÉMO Colombes"]) maisons.push(await cree("MAISONS", { Nom: T(n), Statut: S("1. RUN") }));
const occ = {};
for (const [cle, nom, m, ch, entree, services, courses] of [["martin", "DÉMO MARTIN Jeanne", 0, 2, "2026-09-15", 2171, 320], ["petit", "DÉMO PETIT Simone", 0, 4, "2026-10-01", 1850, 320], ["bernard", "DÉMO BERNARD Lucie", 0, 5, "2025-04-01", 1990, 270], ["dupont", "DÉMO DUPONT Jeanne", 1, 1, "2026-08-20", 2171, 320], ["moreau", "DÉMO MOREAU Andrée", 1, 3, "2026-11-05", 1850, null]]) {
  const c = await cree("CHAMBRES", { "N° Ident.": T(`DÉMO-${m + 1}-${ch}`), "N° CH.": { rich_text: [{ text: { content: "Chambre " + ch } }] }, "🏠 Maisons Partagées": L(maisons[m].id) });
  const s = await cree("SENIORS", { "NOM Prénom": T(nom), "Niveau AIDE": S("AIDE 1") });
  occ[cle] = (await cree("OCCUPATIONS", { "N° OCC": T("OCC-DÉMO-" + ch), SENIORS: L(s.id), CHAMBRES: L(c.id), "Type Séjour": S("PERMANENT"), "Date Entrée": D(entree), "Services appliqués": { number: services }, ...(courses ? { "Courses appliquées": { number: courses } } : {}) })).id;
}
const absence = (corps) => appel(saisie, "/api/saisie/absence", corps);
for (const [cle, motif, depart, retour] of [["petit", "Vacances", 20, 26], ["bernard", "Hospitalisation", 2, 23], ["dupont", "Hospitalisation", 8, null], ["moreau", "Week-end famille", 18, 24]]) egal((await absence({ occupationId: occ[cle], motif, depart: j(depart), retour: retour && j(retour) })).statut, 200, "absence notée : " + cle);
egal((await absence({ occupationId: occ.martin, motif: "Hospitalisation", depart: j(5), retour: null })).statut, 200, "départ noté, retour inconnu");
const { absences } = await appel(remises, "/api/remises?sejour=" + occ.martin);
egal(absences.length, 1, "absence relue dans Notion");
egal((await absence({ occupationId: occ.martin, absenceId: absences[0].id, motif: "Hospitalisation", depart: j(5), retour: j(26) })).statut, 200, "retour complété sur la même absence");
egal((await absence({ occupationId: occ.martin, motif: "Autre", depart: j(10), retour: j(12) })).statut, 422, "absence en double refusée");

const lis = (m) => appel(remises, "/api/remises?mois=" + m), de = (d, nom) => (d.lignes || []).find((l) => l.nom.startsWith("DÉMO " + nom));
let d = await lis(mois);
if (!d.lignes) throw new Error(d.erreur);
console.log(`Calcul du mois : ${d.ms} ms`);
const l = de(d, "MARTIN"), base = A.joursDuMois(avant);
egal([l.jc, l.js, l.courses, l.services], [20, 5, Math.round(32000 * 20 / base) / 100, Math.round(217100 * 5 * 0.3 / base) / 100], "20 jours de courses, 5 jours de services");
egal(de(d, "BERNARD").regime, "Ancien contrat", "ancien contrat reconnu");
egal(de(d, "MOREAU").manque, ["Courses"], "forfait manquant signalé");
const p = await appel(remises, "/api/remises", { action: "preparer", mois }); egal(p.statut, 200, "lignes « À valider » écrites" + (p.erreur || "")); console.log(`Écriture : ${p.ecrites} lignes, ${p.ms} ms`);
egal((await appel(remises, "/api/remises", { action: "preparer", mois })).ecrites, 0, "deuxième passage : rien à réécrire");
await notion(`/pages/${occ.petit}`, { properties: { "Date Entrée": D("2025-06-01"), "Règle absence": S("Nouveau contrat") } }, "PATCH");
egal(de(await lis(mois), "PETIT").regime, "Nouveau contrat", "exception : entrée ancienne, règle des nouveaux contrats");
const v = await appel(remises, "/api/remises", { action: "valider", mois, occupationId: occ.martin, courses: l.courses, services: l.services, remiseCourses: l.courses, remiseServices: l.services });
egal(v.statut, 200, "remise validée" + (v.erreur || ""));
const [ligne] = await requete("AJUSTEMENTS", { property: "OCCUPATION", relation: { contains: occ.martin } });
egal([lit(ligne, "Statut"), lit(ligne, "Total à saisir dans XIMI")], ["Validé", -Math.round((l.courses + l.services) * 100) / 100], "ligne figée dans Notion, total négatif pour XIMI");
egal(de(await lis(suivant), "MARTIN"), undefined, "mois suivant : rien n'est déduit deux fois");
console.log("Toutes les vérifications sont passées. Les fiches DÉMO restent visibles dans le bac à sable.");
