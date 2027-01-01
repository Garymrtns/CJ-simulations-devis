// Absence puis remises du mois, contre un Notion simulé en mémoire.
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { monteDemo } from "./fixtures/notion-memoire.mjs";

// Les mois modifiables dépendent de la date du jour : elle est fixée.
mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-04T09:00:00Z") });
let m;
beforeEach(async () => { m = await monteDemo(); });
const remises = async (mois) => (await m.get("/api/remises?mois=" + mois)).json();
const ligne = (d, nom) => d.lignes.find((l) => l.nom === nom);
const ajus = () => m.base("AJUSTEMENTS");

test("absence notée puis retour complété sur la même ligne ; motif ni dans le journal ni par e-mail", async () => {
  const o = m.ids.martin;
  let r = await m.post("/api/saisie/absence", { occupationId: o, motif: "Hospitalisation", depart: "2026-12-05", retour: null, commentaire: "" });
  assert.equal(r.status, 200, await r.clone().text());
  const { absences } = await (await m.get("/api/remises?sejour=" + o)).json();
  assert.equal(absences.length, 1);
  r = await m.post("/api/saisie/absence", { occupationId: o, absenceId: absences[0].id, motif: "Hospitalisation", depart: "2026-12-05", retour: "2026-12-26" });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(m.base("ABSENCES").filter((p) => p.properties.OCCUPATION.relation[0].id === o).length, 1);
  assert.ok(!/ospitalisation/.test(JSON.stringify(m.base("SAISIES"))));
  assert.equal(m.mails.length, 0);
  const doublon = await m.post("/api/saisie/absence", { occupationId: o, motif: "Autre", depart: "2026-12-10", retour: "2026-12-12" });
  assert.equal(doublon.status, 422);
});

test("couple : deux absences, une par séjour", async () => {
  const r = await m.post("/api/saisie/absence", { occupationId: m.ids.martin, conjointOccupationId: m.ids.petit, motif: "Vacances", depart: "2026-12-01", retour: "2026-12-10" });
  assert.equal(r.status, 200);
  assert.equal(m.base("ABSENCES").length, m.depart.absences + 2);
});

test("préparer écrit une fois, valider fige, le mois suivant ne déduit pas deux fois", async () => {
  await m.post("/api/saisie/absence", { occupationId: m.ids.martin, motif: "Hospitalisation", depart: "2026-12-05", retour: "2026-12-26" });
  const d = await remises("2027-01"), l = ligne(d, "TEST MARTIN Jeanne");
  assert.deepEqual([l.jc, l.js, l.courses, l.services, l.regime], [20, 5, 206.45, 105.05, "Nouvelles règles"]);
  const p1 = await (await m.post("/api/remises", { action: "preparer", mois: "2027-01" })).json();
  assert.ok(p1.ecrites >= 1);
  assert.equal((await (await m.post("/api/remises", { action: "preparer", mois: "2027-01" })).json()).ecrites, 0);
  const n = ajus().length;
  const corps = { action: "valider", mois: "2027-01", occupationId: m.ids.martin, courses: l.courses, services: l.services, remiseCourses: l.courses, remiseServices: l.services };
  assert.equal((await m.post("/api/remises", { ...corps, courses: 1 })).status, 409);
  assert.equal((await m.post("/api/remises", { ...corps, remiseCourses: 100 })).status, 422); // corrigé sans commentaire
  assert.equal((await m.post("/api/remises", corps)).status, 200);
  assert.equal((await m.post("/api/remises", corps)).status, 409);
  assert.equal(ajus().length, n);
  assert.equal(ligne(await remises("2027-02"), "TEST MARTIN Jeanne"), undefined);
  // Le forfait change ensuite : la ligne validée ne bouge pas.
  m.pages[m.ids.martin].properties["Courses appliquées"].number = 999;
  assert.equal(ligne(await remises("2027-01"), "TEST MARTIN Jeanne").courses, 206.45);
  assert.equal(ligne(await remises("2027-02"), "TEST MARTIN Jeanne"), undefined);
});

test("absence corrigée après validation : écart annoncé, puis repris le mois suivant ; XIMI ferme la ligne", async () => {
  await m.post("/api/saisie/absence", { occupationId: m.ids.martin, motif: "Vacances", depart: "2026-12-05", retour: "2026-12-15" });
  const l = ligne(await remises("2027-01"), "TEST MARTIN Jeanne");
  await m.post("/api/remises", { action: "valider", mois: "2027-01", occupationId: m.ids.martin, courses: l.courses, services: 0, remiseCourses: l.courses, remiseServices: 0 });
  await m.post("/api/saisie/absence", { occupationId: m.ids.martin, absenceId: l.absences[0].id, annuler: true });
  assert.equal(ligne(await remises("2027-01"), "TEST MARTIN Jeanne").ecartSuivant.courses, -l.courses);
  assert.equal(ligne(await remises("2027-02"), "TEST MARTIN Jeanne").courses, -l.courses);
  assert.equal((await m.post("/api/remises", { action: "ximi", mois: "2027-01", occupationId: m.ids.martin })).status, 200);
  assert.equal((await m.post("/api/remises", { action: "rouvrir", mois: "2027-01", occupationId: m.ids.martin })).status, 409);
});

test("case cochée : anciennes règles ; forfait manquant : validation refusée", async () => {
  const d = await remises("2027-01"), a = ligne(d, "TEST BERNARD Lucie"), f = ligne(d, "TEST MOREAU Andrée");
  const corps = (l) => ({ action: "valider", mois: "2027-01", occupationId: l.occupationId, courses: l.courses, services: l.services, remiseCourses: l.courses, remiseServices: l.services });
  assert.deepEqual([a.regime, a.jc, a.js, a.courses, a.services], ["Anciennes règles", 20, 20, 174.19, 385.16]);
  assert.equal((await m.post("/api/remises", corps(a))).status, 200);
  assert.deepEqual(f.manque, ["Courses"]);
  assert.equal((await m.post("/api/remises", corps(f))).status, 422);
  // Case décochée ensuite : ce qui est réglé n'est pas repris.
  m.pages[m.pages[m.ids.bernard].properties.SENIORS.relation[0].id].properties["Anciennes règles absence"].checkbox = false;
  assert.equal(ligne(await remises("2027-02"), "TEST BERNARD Lucie"), undefined);
});

test("case décochée : nouvelles règles, quelle que soit la date d'entrée", async () => {
  m.pages[m.pages[m.ids.bernard].properties.SENIORS.relation[0].id].properties["Anciennes règles absence"].checkbox = false;
  const l = ligne(await remises("2027-01"), "TEST BERNARD Lucie");
  assert.deepEqual([l.regime, l.jc, l.js], ["Nouvelles règles", 20, 5]);
});

test("droits : sans le module, ni lecture ni écriture ; bases non branchées, modules fermés", async () => {
  assert.equal((await m.get("/api/remises?mois=2027-01", "autre@exemple.fr")).status, 403);
  assert.equal((await m.get("/api/remises?sejour=" + m.ids.martin, "autre@exemple.fr")).status, 403);
  const { modulesDe } = await import("../netlify/lib/acces.js");
  assert.ok(!(await modulesDe("admin@exemple.fr", { ADMINS: "admin@exemple.fr" })).includes("remises"));
});
