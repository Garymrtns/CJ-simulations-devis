// Parcours de L'Application contre le VRAI Notion, dans le bac à sable (bases « TEST APP · … »).
// Lancé par .github/workflows/notion-app-bac-a-sable.yml avec le jeton de test (secret NOTION_TEST_TOKEN),
// qui n'a accès qu'à la page BAC À SABLE. Aucun e-mail n'est envoyé (NOTIF_ACTIVE=non).
// Le script crée ses données fictives, joue les 7 parcours, relit Notion pour vérifier, puis met
// à la corbeille tout ce qu'il a créé (bac à sable uniquement ; l'application, elle, ne supprime jamais rien).

const BASES = {
  SENIORS: "44570343-bf38-81d6-b973-000bd071f0bc", OCCUPATIONS: "44570343-bf38-81ff-9761-000b7882e3dc",
  CHAMBRES: "44570343-bf38-811b-88c3-000b5ee914fa", PROSPECTS: "44570343-bf38-81f9-abf8-000b4f5ae1f6",
  SAISIES: "44570343-bf38-81c2-b61d-000b9ed925dc", DEVIS: "44570343-bf38-811b-9c7f-000be658e81e",
  MAISONS: "44570343-bf38-8102-b772-000b50e30f20",
};
for (const [k, v] of Object.entries(BASES)) process.env["NOTION_DS_" + k] = v;
process.env.NOTION_DS_DEVIS_ANCIEN = "aucune"; // pas d'ancienne base au bac à sable
process.env.OCC_NUMEROTATION = "max"; // les bases de test ont leur propre ID auto
Object.assign(process.env, {
  NOTION_TOKEN: process.env.NOTION_TEST_TOKEN || "", NOTIF_ACTIVE: "non",
  AUTH_CLIENT_ID: "test", AUTH_CLIENT_SECRET: "test", SESSION_SECRET: "bac-a-sable-" + Date.now(), M365_TENANT_ID: "test",
  ADMINS: "testeur@exemple.fr", AUTH_DOMAINE: "exemple.fr",
});
if (!process.env.NOTION_TOKEN) { console.error("Jeton de test absent (secret NOTION_TEST_TOKEN)."); process.exit(1); }

const { _stockageMemoire } = await import("../netlify/lib/acces.js");
_stockageMemoire();
const { cookieSession, configAuth } = await import("../netlify/lib/session.js");
const { notion, lit, DS } = await import("../netlify/lib/notion-app.js");
const { default: saisie } = await import("../netlify/functions/saisie.js");
const { default: recherche, viderCacheParc } = await import("../netlify/functions/recherche.js");
const { default: devisFn } = await import("../netlify/functions/devis.js");
const { DEVIS: DEVIS_EXEMPLE } = await import("./fixtures/devis-rueil-ch2.mjs");

const cree = [];
const resultats = [];
const ck = cookieSession({ email: "testeur@exemple.fr", nom: "Testeur Bac à sable" }, configAuth()).split(";")[0];
const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); };
const page = (id) => notion(`/pages/${id}`);
async function creePage(base, properties) { const p = await notion("/pages", { parent: { type: "data_source_id", data_source_id: BASES[base] }, properties }); cree.push(p.id); return p; }
const titre = (t) => ({ title: [{ text: { content: t } }] });
async function appel(module, corps) {
  const r = await saisie(new Request("https://bac-a-sable.test/api/saisie/" + module, { method: "POST", headers: { cookie: ck, "content-type": "application/json" }, body: JSON.stringify(corps) }));
  const j = await r.json();
  return { statut: r.status, ...j };
}
async function cherche(params) {
  const r = await recherche(new Request("https://bac-a-sable.test/api/recherche?" + new URLSearchParams(params), { headers: { cookie: ck } }));
  return r.json();
}
async function verifie(nom, fn) {
  try { await fn(); resultats.push(["OK", nom]); console.log("OK      " + nom); }
  catch (e) { resultats.push(["ÉCHEC", nom, e.message]); console.log("ÉCHEC   " + nom + " : " + e.message); }
}
const egal = (a, b, quoi) => { if (a !== b) throw new Error(`${quoi} : attendu « ${b} », obtenu « ${a} »`); };
// Les pages créées par l'application sont aussi suivies pour le nettoyage final.
const suit = async (base, filtre) => { const r = await notion(`/data_sources/${BASES[base]}/query`, { filter: filtre, page_size: 100 }); r.results.forEach((p) => cree.includes(p.id) || cree.push(p.id)); return r.results; };

try {
  // 0. Données fictives : une maison ouverte, trois chambres.
  const maison = await creePage("MAISONS", { Nom: titre("TEST Rueil-Malmaison"), Statut: { select: { name: "1. RUN" } } });
  const ch = {};
  for (const n of ["02", "05", "07", "09", "11", "12"]) ch[n] = await creePage("CHAMBRES", { "N° Ident.": titre("TEST-RUEIL-" + n), "N° CH.": { rich_text: [{ text: { content: "Chambre " + Number(n) } }] }, "🏠 Maisons Partagées": { relation: [{ id: maison.id }] } });
  viderCacheParc();

  await verifie("Recherche : chambres et disponibilités lues dans Notion", async () => {
    const r = await cherche({ type: "chambres" });
    const c = r.resultats.find((x) => x.id === ch["02"].id);
    if (!c) throw new Error("chambre TEST-RUEIL-02 absente du parc");
    egal(c.maison, "TEST Rueil-Malmaison", "maison (formule)");
    egal(c.dispo, "libre", "disponibilité");
  });

  // Module Devis : ligne dans la base DEVIS (colonnes, PDF joint)
  await verifie("Devis : ligne créée dans la base DEVIS, colonnes remplies, PDF joint", async () => {
    const d = { ...DEVIS_EXEMPLE, titre: "TEST BASILE Jeanne", commercialId: null,
      chambre: { ...DEVIS_EXEMPLE.chambre, maisonPage: maison.id }, colonnes: { ...DEVIS_EXEMPLE.colonnes, chambreId: ch["02"].id } };
    const r = await devisFn(new Request("https://bac-a-sable.test/api/devis", { method: "POST", headers: { cookie: ck, "content-type": "application/json" }, body: JSON.stringify(d) }));
    const j = await r.json();
    egal(r.status, 200, "réponse (" + (j.erreur || "") + ")");
    cree.push(j.id);
    const p = await page(j.id);
    egal(lit(p, "Nom"), "TEST BASILE Jeanne", "nom");
    egal(lit(p, "Statut"), "Créé", "statut");
    egal(lit(p, "Reste à charge"), 3617.5, "reste à charge exact");
    egal(lit(p, "Total brut"), 4180, "total brut");
    egal(lit(p, "Configuration"), "Une personne", "configuration");
    egal(lit(p, "Chambre")[0], ch["02"].id, "chambre");
    egal(lit(p, "Maison")[0], maison.id, "maison");
    const pdf = p.properties["PDF"].files || [];
    egal(pdf.length, 1, "PDF joint");
    if (!/\.pdf$/i.test(pdf[0].name || "")) throw new Error("nom du PDF : " + pdf[0].name);
  });

  // Couples
  await verifie("Couple dans une même chambre : deux fiches reliées (Conjoint), deux occupations « Couple »", async () => {
    const sej = { type: "PERMANENT", entree: jour(15) };
    const r = await appel("arrivee", { personnes: [
      { nom: "test roux", prenom: "paul", genre: "Masculin", niveau: "AIDE 1", chambreId: ch["09"].id, sejour: sej },
      { nom: "test roux", prenom: "lucienne", genre: "Féminin", niveau: "AIDE 2", chambreId: ch["09"].id, sejour: sej }] });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const occs = await suit("OCCUPATIONS", { property: "CHAMBRES", relation: { contains: ch["09"].id } });
    egal(occs.length, 2, "deux occupations");
    if (!occs.every((o) => lit(o, "Couple") === true)) throw new Error("case Couple non cochée");
    const [paul] = await suit("SENIORS", { property: "NOM Prénom", title: { equals: "TEST ROUX Paul" } });
    const [lucienne] = await suit("SENIORS", { property: "NOM Prénom", title: { equals: "TEST ROUX Lucienne" } });
    egal(lit(paul, "Conjoint")[0], lucienne.id, "conjoint de Paul");
    egal(lit(lucienne, "Conjoint")[0], paul.id, "conjointe de Lucienne");
  });

  await verifie("Couple dans deux chambres : deux occupations distinctes, sans « Couple »", async () => {
    const sej = { type: "PERMANENT", entree: jour(15) };
    const r = await appel("arrivee", { personnes: [
      { nom: "test blanc", prenom: "henri", genre: "Masculin", niveau: "AIDE 1", chambreId: ch["11"].id, sejour: sej },
      { nom: "test blanc", prenom: "suzanne", genre: "Féminin", niveau: "AIDE 1", chambreId: ch["12"].id, sejour: sej }] });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const [o1] = await suit("OCCUPATIONS", { property: "CHAMBRES", relation: { contains: ch["11"].id } });
    const [o2] = await suit("OCCUPATIONS", { property: "CHAMBRES", relation: { contains: ch["12"].id } });
    if (!o1 || !o2) throw new Error("occupation manquante");
    egal(lit(o1, "Couple"), false, "Couple chambre 11");
    egal(lit(o2, "Couple"), false, "Couple chambre 12");
    await suit("SENIORS", { property: "NOM Prénom", title: { contains: "TEST BLANC" } });
  });

  // 1. Prospect chaud
  let prospectId;
  await verifie("Prospect chaud : fiche créée avec toutes les colonnes", async () => {
    const r = await appel("prospect", { personnes: [{ nom: "test martin", prenom: "jeanne" }], chambres: [ch["02"].id], confiance: "Très fort", typeSejour: "PERMANENT", delai: "Un mois", commentaire: "Bac à sable" });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const [p] = await suit("PROSPECTS", { property: "Prospect", title: { equals: "TEST MARTIN Jeanne" } });
    prospectId = p.id;
    egal(lit(p, "Statut"), "Actif", "statut");
    egal(lit(p, "Arrivée au plus tard"), (() => { const d = new Date(jour(0) + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); })(), "arrivée au plus tard");
    egal(lit(p, "Chambres visées")[0], ch["02"].id, "chambre visée");
  });

  // 2. Arrivée depuis le prospect, avec un devis
  let occId;
  await verifie("Arrivée : senior + occupation numérotée + prospect converti + devis accepté + journal", async () => {
    const devis = await creePage("DEVIS", { Nom: titre("TEST MARTIN Jeanne"), Statut: { select: { name: "Créé" } }, Chambre: { relation: [{ id: ch["02"].id }] } });
    const r = await appel("arrivee", { personnes: [{ nom: "test martin", prenom: "jeanne", genre: "Féminin", niveau: "AIDE 1", chambreId: ch["02"].id, sejour: { type: "PERMANENT", entree: jour(10) } }], prospectIds: [prospectId], devisId: devis.id, origine: "Prospect chaud" });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const [o] = await suit("OCCUPATIONS", { property: "CHAMBRES", relation: { contains: ch["02"].id } });
    occId = o.id;
    if (!/^OCC-\d{4}$/.test(lit(o, "N° OCC"))) throw new Error("numéro d'occupation : " + lit(o, "N° OCC"));
    egal(lit(o, "Date Entrée"), jour(10), "date d'entrée");
    egal(lit(o, "Type Séjour"), "PERMANENT", "type");
    egal(lit(await page(prospectId), "Statut"), "Converti", "prospect");
    egal(lit(await page(devis.id), "Statut"), "Accepté", "devis");
    egal(lit(o, "Devis (application)")[0], devis.id, "devis relié à l'occupation");
    await suit("SENIORS", { property: "NOM Prénom", title: { equals: "TEST MARTIN Jeanne" } });
    const journal = await suit("SAISIES", { property: "Occupations créées", relation: { contains: o.id } });
    egal(journal.length, 1, "ligne du journal");
    egal(lit(journal[0], "Statut saisie"), "Traitée", "statut du journal");
    egal(lit(journal[0], "Notification CODIR envoyée"), false, "notification (coupée pendant le test)");
    egal(lit(journal[0], "Motif notification"), "notifications coupées (NOTIF_ACTIVE=non)", "motif notification");
  });

  await verifie("Arrivée refusée : chambre déjà réservée (contrôle relu dans Notion)", async () => {
    const r = await appel("arrivee", { personnes: [{ nom: "test durand", prenom: "odette", niveau: "AIDE 2", chambreId: ch["02"].id, sejour: { type: "TEST CJ", entree: jour(20), fin: jour(41) } }] });
    egal(r.statut, 422, "réponse");
    if (!/déjà prise/.test(r.erreur)) throw new Error("message : " + r.erreur);
  });

  await verifie("Modifier l'arrivée prévue : nouvelle date et passage en court séjour", async () => {
    const r = await appel("modifier-arrivee", { occupationId: occId, entree: jour(12), type: "TEMPO. CONVERTIBLE", fin: jour(40), raison: "Bac à sable" });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const o = await page(occId);
    egal(lit(o, "Date Entrée"), jour(12), "entrée");
    egal(lit(o, "Date Sortie"), jour(40), "sortie");
    egal(lit(o, "Fin immersion / Temp."), jour(40), "fin temporaire");
  });

  await verifie("Recherche : séjour prévu retrouvé par le nom", async () => {
    viderCacheParc();
    const r = await cherche({ type: "occupations", q: "TEST MARTIN", quand: "prevues" });
    if (!r.resultats.some((x) => x.id === occId)) throw new Error("séjour non trouvé : " + JSON.stringify(r).slice(0, 200));
  });

  await verifie("Modifier le séjour : passage en permanent (dates de fin effacées)", async () => {
    const r = await appel("sejour", { occupationId: occId, nature: "type", type: "PERMANENT" });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const o = await page(occId);
    egal(lit(o, "Type Séjour"), "PERMANENT", "type");
    egal(lit(o, "Date Sortie"), null, "sortie effacée");
  });

  await verifie("Annulation : sortie = entrée, raison notée, prospect recyclé, rien de supprimé", async () => {
    const r = await appel("annulation", { occupationId: occId, raison: "Bac à sable", devenirProspect: "À recycler", prospectIds: [prospectId] });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const o = await page(occId);
    egal(o.in_trash || o.archived || false, false, "occupation toujours présente");
    egal(lit(o, "Date Sortie"), lit(o, "Date Entrée"), "sortie = entrée");
    if (!/^Arrivée annulée · /.test(lit(o, "Raisons de sortie"))) throw new Error("raisons : " + lit(o, "Raisons de sortie"));
    egal(lit(await page(prospectId), "Statut"), "À recycler", "prospect");
  });

  // 3. Séjour en cours : transfert puis départ
  let occEnCours;
  await verifie("Transfert : séjour clos (motif Transfert chambre) et nouveau séjour", async () => {
    const s = await creePage("SENIORS", { "NOM Prénom": titre("TEST LAMBERT Pierre"), "Niveau AIDE": { select: { name: "AIDE 2" } } });
    const ancien = await creePage("OCCUPATIONS", { "N° OCC": titre("OCC-9990"), SENIORS: { relation: [{ id: s.id }] }, CHAMBRES: { relation: [{ id: ch["05"].id }] }, "Type Séjour": { select: { name: "PERMANENT" } }, "Date Entrée": { date: { start: jour(-90) } } });
    const r = await appel("transfert", { occupationId: ancien.id, chambreId: ch["07"].id, date: jour(2), raison: "Bac à sable" });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const a = await page(ancien.id);
    egal(lit(a, "Date Sortie"), jour(2), "sortie de l'ancien séjour");
    egal(lit(a, "Motif de sortie"), "Transfert chambre", "motif");
    const [n] = await suit("OCCUPATIONS", { property: "CHAMBRES", relation: { contains: ch["07"].id } });
    egal(lit(n, "Date Entrée"), jour(2), "entrée du nouveau séjour");
    egal(lit(n, "SENIORS")[0], s.id, "même senior");
    occEnCours = n.id;
  });

  await verifie("Départ : date de fin de préavis et motif", async () => {
    const r = await appel("depart", { occupationId: occEnCours, date: jour(60), confirmePreavis: true, motif: "EHPAD", raisons: "Bac à sable" });
    egal(r.statut, 200, "réponse (" + (r.erreur || "") + ")");
    const o = await page(occEnCours);
    egal(lit(o, "Date Sortie"), jour(60), "sortie");
    egal(lit(o, "Motif de sortie"), "EHPAD", "motif");
  });

  await verifie("Valeur de liste inconnue : refusée, rien de créé", async () => {
    const avant = (await notion(`/data_sources/${BASES.SENIORS}/query`, { page_size: 100 })).results.length;
    const r = await appel("arrivee", { personnes: [{ nom: "test x", prenom: "y", genre: "Inconnu", niveau: "AIDE 1", chambreId: ch["05"].id, sejour: { type: "PERMANENT", entree: jour(200) } }] });
    egal(r.statut, 422, "réponse");
    const apres = (await notion(`/data_sources/${BASES.SENIORS}/query`, { page_size: 100 })).results.length;
    egal(apres, avant, "aucune fiche créée");
  });
} finally {
  // Nettoyage du bac à sable (le test seulement).
  for (const id of cree.reverse()) { try { await notion(`/pages/${id}`, { in_trash: true }, "PATCH"); } catch { /* déjà parti */ } }
  const ko = resultats.filter((r) => r[0] !== "OK");
  console.log(`\n${resultats.length - ko.length} / ${resultats.length} vérifications réussies ; ${cree.length} pages de test mises à la corbeille.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## L'Application contre Notion (bac à sable)\n\n| Résultat | Vérification | Détail |\n|---|---|---|\n${resultats.map((r) => `| ${r[0]} | ${r[1]} | ${r[2] || ""} |`).join("\n")}\n`);
  }
  if (ko.length || !resultats.length) process.exitCode = 1;
}
