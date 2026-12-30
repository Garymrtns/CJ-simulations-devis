// Parcours de saisie contre un Notion simulé en mémoire : écritures, ordre, contrôles, journal, e-mail CODIR.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { cookieSession, configAuth } from "../netlify/lib/session.js";
import { _remplaceClient, DS, COLONNES } from "../netlify/lib/notion-app.js";

Object.assign(process.env, { AUTH_CLIENT_ID: "app", AUTH_CLIENT_SECRET: "s", SESSION_SECRET: "cle-test", M365_TENANT_ID: "t",
  M365_CLIENT_ID: "c", M365_CLIENT_SECRET: "s", NOTION_TOKEN: "x", OCC_NUMEROTATION: "max", ADMINS: "admin@exemple.fr", AUTH_DOMAINE: "exemple.fr" });
const { _stockageMemoire } = await import("../netlify/lib/acces.js");
_stockageMemoire();
const { default: saisie } = await import("../netlify/functions/saisie.js");

const OPTIONS = {
  "Type Séjour": ["PERMANENT", "TEST CJ", "TEMPO. CONVERTIBLE", "TEMPO. FERME"], "Niveau AIDE": ["AIDE 1", "AIDE 2", "AIDE 3"], Genre: ["Féminin", "Masculin", "Couple"],
  "Motif de sortie": ["Décès", "EHPAD", "Transfert chambre", "Hospitalisation", "Temporaire", "Retour à Domicile", "RSS", "Autonomie --"],
  Statut: ["Actif", "À recycler", "Converti", "Abandonné"], "Statut saisie": ["À traiter", "Traitée", "Bloquée"], "Statut du devis": ["Brouillon", "Envoyé", "Accepté", "Refusé"],
  Type: ["Personne", "Couple"], Confiance: ["Très fort", "Fort"], "Type de séjour envisagé": ["PERMANENT", "TEST CJ", "TEMPO. CONVERTIBLE", "TEMPO. FERME"],
  "Délai annoncé": ["Une semaine", "2 semaines", "3 semaines", "Un mois", "2 mois", "Date précise"], "Durée": ["1 semaine (7 jours)", "1 mois"], "Déjà suivi": ["Non", "Oui"],
};
let pages, appels, mails, n;
const base = (dsId) => Object.keys(DS).find((k) => DS[k] === dsId);
function schemaDe(nom) {
  const props = {};
  for (const col of [...(COLONNES[nom] || []), "ID auto", "N° saisie", "N° CH.", "N° Ident.", "Maison"]) props[col] = OPTIONS[col] ? { id: col, type: "select", select: { options: OPTIONS[col].map((name) => ({ name })) } } : { id: col, type: "x" };
  return { properties: props };
}
const val = (p) => (p.title ? { type: "title", title: [{ plain_text: p.title[0]?.text.content || "" }] } : p.rich_text ? { type: "rich_text", rich_text: p.rich_text.map((x) => ({ plain_text: x.text.content })) }
  : "date" in p ? { type: "date", date: p.date } : "select" in p ? { type: "select", select: p.select } : "checkbox" in p ? { type: "checkbox", checkbox: p.checkbox }
  : p.relation ? { type: "relation", relation: p.relation } : p);
function cree(nom, props) {
  const id = "p" + ++n; const properties = {};
  for (const [k, v] of Object.entries(props)) properties[k] = val(v);
  if (nom === "OCCUPATIONS") properties["ID auto"] = { type: "unique_id", unique_id: { number: n } };
  if (nom === "SAISIES") properties["N° saisie"] = { type: "unique_id", unique_id: { number: n } };
  pages[id] = { id, url: "https://notion.so/" + id, _base: nom, created_time: "2027-01-01T10:00:00Z", properties };
  return pages[id];
}
beforeEach(() => {
  pages = {}; appels = []; mails = []; n = 0;
  cree("CHAMBRES", { "N° Ident.": { title: [{ text: { content: "RUEIL-02" } }] }, "N° CH.": { rich_text: [{ text: { content: "Chambre 2" } }] } });
  pages.p1.properties.Maison = { type: "formula", formula: { type: "string", string: "Rueil-Malmaison" } };
  _remplaceClient(async (url, init) => {
    const u = new URL(url); const corps = init.body ? JSON.parse(init.body) : null;
    appels.push(init.method + " " + u.pathname);
    let m;
    if ((m = u.pathname.match(/^\/v1\/data_sources\/([^/]+)$/))) return Response.json(schemaDe(base(m[1])));
    if ((m = u.pathname.match(/^\/v1\/data_sources\/([^/]+)\/query$/))) {
      let res = Object.values(pages).filter((p) => p._base === base(m[1]));
      const f = corps.filter;
      if (f && f.relation) res = res.filter((p) => (p.properties[f.property]?.relation || []).some((r) => r.id === f.relation.contains));
      if (corps.sorts) res.sort((a, b) => (b.properties["ID auto"]?.unique_id.number || 0) - (a.properties["ID auto"]?.unique_id.number || 0));
      return Response.json({ results: res, has_more: false });
    }
    if (u.pathname === "/v1/pages" && init.method === "POST") return Response.json(cree(base(corps.parent.data_source_id), corps.properties));
    if ((m = u.pathname.match(/^\/v1\/pages\/([^/]+)$/))) {
      if (init.method === "PATCH") for (const [k, v] of Object.entries(corps.properties)) pages[m[1]].properties[k] = val(v);
      return Response.json(pages[m[1]]);
    }
    return Response.json({});
  });
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("oauth2")) return Response.json({ access_token: "j" });
    if (String(url).includes("sendMail")) { mails.push(JSON.parse(init.body).message); return new Response(null, { status: 202 }); }
    throw new Error("réseau inattendu " + url);
  };
});
const ck = (email) => cookieSession({ email, nom: "Gary MARTINS" }, configAuth()).split(";")[0];
const envoie = (module, corps, email = "admin@exemple.fr") => saisie(new Request("https://app.test/api/saisie/" + module, { method: "POST", headers: { cookie: ck(email), "content-type": "application/json" }, body: JSON.stringify(corps) }));
const futur = (j) => { const d = new Date(); d.setDate(d.getDate() + j); return d.toISOString().slice(0, 10); };

test("arrivée : fiche senior, occupation numérotée, journal, e-mail CODIR", async () => {
  const r = await envoie("arrivee", { personnes: [{ nom: "martin", prenom: "jeanne", genre: "Féminin", niveau: "AIDE 1", chambreId: "p1", sejour: { type: "PERMANENT", entree: futur(5) } }] });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  const seniors = Object.values(pages).filter((p) => p._base === "SENIORS");
  const occs = Object.values(pages).filter((p) => p._base === "OCCUPATIONS");
  assert.equal(seniors[0].properties["NOM Prénom"].title[0].plain_text, "MARTIN Jeanne");
  assert.equal(occs[0].properties["N° OCC"].title[0].plain_text, "OCC-0001");
  assert.equal(occs[0].properties["Date Sortie"], undefined);
  const journal = Object.values(pages).find((p) => p._base === "SAISIES");
  assert.equal(journal.properties["Notification CODIR envoyée"].checkbox, true);
  assert.match(mails[0].subject, /^\[CJ\] Nouvelle arrivée · MARTIN Jeanne · Rueil-Malmaison, Chambre 2/);
  // ordre : senior, occupation, journal
  const creations = Object.values(pages).map((p) => p._base).slice(1);
  assert.deepEqual(creations, ["SENIORS", "OCCUPATIONS", "SAISIES"]);
});

test("chambre prise : refus clair, rien n'est écrit", async () => {
  cree("OCCUPATIONS", { "N° OCC": { title: [{ text: { content: "OCC-0100" } }] }, CHAMBRES: { relation: [{ id: "p1" }] }, "Date Entrée": { date: { start: futur(-100) } } });
  const avant = Object.keys(pages).length;
  const r = await envoie("arrivee", { personnes: [{ nom: "X", prenom: "Y", chambreId: "p1", sejour: { type: "PERMANENT", entree: futur(5) } }] });
  assert.equal(r.status, 422);
  assert.match((await r.json()).erreur, /Chambre déjà prise : séjour OCC-0100/);
  assert.equal(Object.keys(pages).length, avant);
  assert.equal(mails.length, 0);
});

test("droits : une commerciale non testeuse ne peut pas enregistrer d'arrivée", async () => {
  const r = await envoie("arrivee", { personnes: [] }, "commerciale@exemple.fr");
  assert.equal(r.status, 403);
});

test("annulation : sortie = entrée, raison, prospect recyclé, rien d'archivé", async () => {
  const s = cree("SENIORS", { "NOM Prénom": { title: [{ text: { content: "ROUX Paul" } }] } });
  const o = cree("OCCUPATIONS", { "N° OCC": { title: [{ text: { content: "OCC-0200" } }] }, CHAMBRES: { relation: [{ id: "p1" }] }, SENIORS: { relation: [{ id: s.id }] }, "Date Entrée": { date: { start: futur(20) } }, "Type Séjour": { select: { name: "PERMANENT" } } });
  const pr = cree("PROSPECTS", { Prospect: { title: [{ text: { content: "ROUX Paul" } }] }, Statut: { select: { name: "Converti" } } });
  const r = await envoie("annulation", { occupationId: o.id, raison: "Famille a choisi une autre solution", devenirProspect: "À recycler", prospectIds: [pr.id] });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(pages[o.id].properties["Date Sortie"].date.start, futur(20));
  assert.match(pages[o.id].properties["Raisons de sortie"].rich_text[0].plain_text, /^Arrivée annulée · /);
  assert.equal(pages[pr.id].properties.Statut.select.name, "À recycler");
  assert.ok(!appels.some((a) => a.startsWith("DELETE")));
  assert.match(mails[0].subject, /^\[CJ\] Arrivée annulée · ROUX Paul/);
});

test("transfert : ancienne occupation close, nouvelle créée", async () => {
  cree("CHAMBRES", { "N° Ident.": { title: [{ text: { content: "RUEIL-05" } }] }, "N° CH.": { rich_text: [{ text: { content: "Chambre 5" } }] } });
  const ch5 = "p" + n; pages[ch5].properties.Maison = { type: "formula", formula: { type: "string", string: "Rueil-Malmaison" } };
  const s = cree("SENIORS", { "NOM Prénom": { title: [{ text: { content: "LAMBERT Jeanne" } }] } });
  const o = cree("OCCUPATIONS", { "N° OCC": { title: [{ text: { content: "OCC-0300" } }] }, CHAMBRES: { relation: [{ id: "p1" }] }, SENIORS: { relation: [{ id: s.id }] }, "Date Entrée": { date: { start: futur(-200) } }, "Type Séjour": { select: { name: "PERMANENT" } } });
  const r = await envoie("transfert", { occupationId: o.id, chambreId: ch5, date: futur(3), raison: "Chambre plus grande" });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(pages[o.id].properties["Motif de sortie"].select.name, "Transfert chambre");
  const nouvelle = Object.values(pages).find((p) => p._base === "OCCUPATIONS" && p.properties.CHAMBRES?.relation[0]?.id === ch5);
  assert.equal(nouvelle.properties["N° OCC"].title[0].plain_text, "OCC-0301");
  assert.equal(nouvelle.properties["Date Entrée"].date.start, futur(3));
});

test("valeur de liste inconnue : refusée au lieu d'être créée", async () => {
  const r = await envoie("arrivee", { personnes: [{ nom: "A", prenom: "B", niveau: "AIDE 1", genre: "Autre", chambreId: "p1", sejour: { type: "PERMANENT", entree: futur(5) } }] });
  assert.equal(r.status, 422);
  assert.match((await r.json()).erreur, /Genre/);
  assert.equal(Object.values(pages).filter((p) => p._base === "SENIORS").length, 0);
});

test("arrivée depuis un ancien devis : relié par « Simulation (devis) », l'ancienne base n'est pas modifiée", async () => {
  const r = await envoie("arrivee", { personnes: [{ nom: "durand", prenom: "paul", genre: "Masculin", niveau: "AIDE 2", chambreId: "p1", sejour: { type: "PERMANENT", entree: futur(8) } }], devisAncienId: "ancien-1" });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const occ = Object.values(pages).find((p) => p._base === "OCCUPATIONS");
  assert.deepEqual(occ.properties["Simulation (devis)"].relation, [{ id: "ancien-1" }]);
  assert.equal(occ.properties["Devis (application)"], undefined);
  assert.ok(!appels.some((a) => a.startsWith("PATCH /v1/pages/ancien-1")));
});

test("numéro d'occupation : même règle que l'automatisation Notion (ID auto - 14)", async () => {
  process.env.OCC_DECALAGE = "0"; // le Notion simulé numérote ses pages à partir de 1
  delete process.env.OCC_NUMEROTATION;
  try {
    cree("OCCUPATIONS", { "N° OCC": { title: [{ text: { content: "OCC-0009" } }] }, "Date Entrée": { date: { start: futur(-400) } }, "Date Sortie": { date: { start: futur(-300) } } });
    const r = await envoie("arrivee", { personnes: [{ nom: "petit", prenom: "anne", genre: "Féminin", niveau: "AIDE 1", chambreId: "p1", sejour: { type: "PERMANENT", entree: futur(5) } }] });
    assert.equal(r.status, 200);
    const occ = Object.values(pages).filter((p) => p._base === "OCCUPATIONS").pop();
    const id = occ.properties["ID auto"].unique_id.number;
    assert.equal(occ.properties["N° OCC"].title[0].plain_text, "OCC-" + String(id).padStart(4, "0"));
    assert.notEqual(id, 10); // le numéro provisoire (OCC-0010) a bien été remplacé
  } finally { delete process.env.OCC_DECALAGE; process.env.OCC_NUMEROTATION = "max"; }
});

test("prospect couple dans deux chambres : chaque fiche vise sa propre chambre", async () => {
  const c2 = cree("CHAMBRES", { "N° Ident.": { title: [{ text: { content: "RUEIL-02" } }] } });
  const r = await envoie("prospect", { personnes: [{ nom: "durand", prenom: "luc" }, { nom: "durand", prenom: "eva" }], chambres: ["p1", c2.id], deuxChambres: true,
    confiance: "Fort", typeSejour: "PERMANENT", delai: "Date précise", arrivee: futur(20) });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  const fiches = Object.values(pages).filter((p) => p._base === "PROSPECTS").slice(-2);
  assert.deepEqual(fiches.map((p) => p.properties["Chambres visées"].relation.map((x) => x.id)), [["p1"], [c2.id]]);
  const refus = await envoie("prospect", { personnes: [{ nom: "a", prenom: "b" }, { nom: "a", prenom: "c" }], chambres: ["p1"], deuxChambres: true, confiance: "Fort", typeSejour: "PERMANENT", delai: "Date précise", arrivee: futur(20) });
  assert.equal(refus.status, 422);
});

test("prospect court séjour « Autre durée » : fin estimée enregistrée, Durée vide ; sans fin, refus", async () => {
  const base = { personnes: [{ nom: "petit", prenom: "rose" }], chambres: ["p1"], confiance: "Fort", typeSejour: "TEMPO. FERME", delai: "Date précise", arrivee: futur(10) };
  const r = await envoie("prospect", { ...base, duree: null, sortie: futur(55) });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const fiche = Object.values(pages).filter((p) => p._base === "PROSPECTS").pop();
  assert.equal(fiche.properties["Sortie estimée"].date.start, futur(55));
  assert.ok(!fiche.properties["Durée"] || !fiche.properties["Durée"].select);
  assert.equal((await envoie("prospect", { ...base, duree: null, sortie: null })).status, 422);
  assert.equal((await envoie("prospect", { ...base, duree: null, sortie: futur(5) })).status, 422);
});
