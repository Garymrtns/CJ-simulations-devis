import { test } from "node:test";
import assert from "node:assert/strict";
import * as A from "../app/remises.js";

const occ = { entree: "2026-09-01", sortie: null }, forfaits = { courses: 320, services: 2171 };
const calc = (absences, mois, plus = {}) => A.calculeRemise({ absences: [].concat(absences), occ, mois, forfaits, ...plus });
const abs = (depart, retour, motif = "Hospitalisation") => ({ depart, retour, motif });

test("exemple du document : 20 jours pleins d'hospitalisation en novembre (30 jours)", () => {
  const r = calc(abs("2026-11-02", "2026-11-23"), "2026-12");
  assert.deepEqual([r.jc, r.js, r.courses, r.services], [20, 5, 213.33, 108.55]);
});
test("seuil courses : 3 jours pleins rien, 4 jours pleins tout depuis le 1er jour", () => {
  assert.equal(calc(abs("2027-01-10", "2027-01-14", "Vacances"), "2027-02").vide, true);
  const r = calc(abs("2027-01-10", "2027-01-15", "Vacances"), "2027-02");
  assert.deepEqual([r.jc, r.courses], [4, 41.29]);
});
test("services : rien hors hospitalisation, même après 16 jours", () => {
  const r = calc(abs("2027-01-01", "2027-01-31", "Vacances"), "2027-02");
  assert.deepEqual([r.jc, r.js, r.services], [29, 0, 0]);
  assert.equal(calc(abs("2027-01-01", "2027-01-17"), "2027-02").js, 0); // 15 jours pleins
  assert.equal(calc(abs("2027-01-01", "2027-01-18"), "2027-02").js, 1); // 16e jour
});
test("absence à venir, dates connues : déduite tout de suite, puis plus rien le mois suivant", () => {
  const a = abs("2027-02-05", "2027-02-15", "Vacances");
  const fev = calc(a, "2027-02");
  assert.equal(fev.jc, 9);
  assert.equal(calc(a, "2027-03", { accorde: [fev.detail] }).vide, true);
});
test("retour inconnu : seuls les jours du mois écoulé, puis le 16e jour tombe en continu", () => {
  const ouverte = abs("2027-01-25", null);
  const fev = calc(ouverte, "2027-02");
  assert.deepEqual([fev.jc, fev.js], [6, 0]);
  const mars = calc(abs("2027-01-25", "2027-02-20"), "2027-03", { accorde: [fev.detail] });
  assert.deepEqual([mars.jc, mars.js], [19, 10]); // 16e jour = 10 février, jusqu'au 19
});
test("seuil franchi seulement le mois suivant : les jours du mois d'avant sont rattrapés", () => {
  const fev = calc(abs("2027-01-29", null, "Vacances"), "2027-02");
  assert.equal(fev.vide, true); // 2 jours constatés
  const mars = calc(abs("2027-01-29", "2027-02-04", "Vacances"), "2027-03", { accorde: [fev.detail] });
  assert.deepEqual(mars.detail["2027-01"].c, 2);
  assert.deepEqual(mars.detail["2027-02"].c, 3);
});
test("retour plus tôt que prévu : reprise de la différence", () => {
  const fev = calc(abs("2027-02-05", "2027-02-15", "Vacances"), "2027-02");
  const mars = calc(abs("2027-02-05", "2027-02-12", "Vacances"), "2027-03", { accorde: [fev.detail] });
  assert.deepEqual([mars.jc, mars.courses], [-3, -34.29]);
  // Retour sous le seuil, ou absence annulée : tout est repris.
  assert.equal(calc({ ...abs("2027-02-05", "2027-02-15"), annulee: true }, "2027-03", { accorde: [fev.detail] }).jc, -9);
});
test("forfait modifié : les mois déjà réglés gardent leur ancien forfait", () => {
  const a = abs("2027-02-05", "2027-02-15", "Vacances"), fev = calc(a, "2027-02");
  assert.equal(calc(a, "2027-03", { accorde: [fev.detail], forfaits: { courses: 400, services: 2500 } }).vide, true);
  const plus = calc(abs("2027-02-05", "2027-02-16", "Vacances"), "2027-03", { accorde: [fev.detail], forfaits: { courses: 400, services: 2500 } });
  assert.equal(plus.courses, 11.43); // 1 jour à 320 €
});
test("absence au-delà du mois facturé : le reste attend la facture suivante", () => {
  const a = abs("2027-02-20", "2027-03-11", "Vacances"), fev = calc(a, "2027-02");
  assert.equal(fev.jc, 8);
  assert.equal(calc(a, "2027-03", { accorde: [fev.detail] }).jc, 10);
});
test("sortie définitive, début du suivi, forfait manquant", () => {
  assert.equal(A.joursDus(abs("2027-01-05", null), { entree: "2026-09-01", sortie: "2027-01-15" }, "2027-02")["2027-01"].c, 9);
  assert.deepEqual(Object.keys(calc(abs("2026-11-20", "2027-01-10"), "2027-01", { depuis: "2026-12" }).detail), ["2026-12", "2027-01"]);
  assert.deepEqual(calc(abs("2027-01-05", "2027-01-15"), "2027-02", { forfaits: { courses: null, services: 1 } }).manque, ["Courses"]);
});
test("contrôles de saisie", () => {
  assert.equal(A.controleAbsence(abs("2027-01-10", "2027-01-10"), occ).length, 1);
  assert.equal(A.controleAbsence(abs("2026-08-10", null), occ).length, 1);
  assert.equal(A.controleAbsence(abs("2027-01-10", "2027-01-12"), occ, [{ id: "x", ...abs("2027-01-05", null) }]).length, 1);
  assert.equal(A.controleAbsence(abs("2027-01-10", null), occ, [{ id: "x", ...abs("2027-01-05", "2027-01-10") }]).length, 0);
  assert.equal(A.controleAbsence({ ...abs("2027-01-10", null), motif: "Inventé" }, occ).length, 1);
});
test("ancien ou nouveau contrat : un transfert garde la date d'origine", () => {
  const a = { id: "a", entree: "2025-03-01", sortie: "2026-10-01", raisons: "Transfert vers Chambre 3", seniors: ["s"] }, b = { id: "b", entree: "2026-10-01", seniors: ["s"] };
  assert.equal(A.regime(A.entreeOrigine(b, [a, b])), "Ancien contrat");
  assert.equal(A.regime("2026-08-12"), "Nouveau contrat");
  assert.equal(A.regimeSejour(b, [a, b]), "Ancien contrat");
  // Exception notée sur le séjour : elle l'emporte sur la date, et suit un transfert de chambre.
  const exc = { ...a, regleAbsence: "Nouveau contrat" };
  assert.equal(A.regimeSejour(exc, [exc]), "Nouveau contrat");
  assert.equal(A.regimeSejour(b, [exc, b]), "Nouveau contrat");
});
test("présence du mois", () => {
  assert.deepEqual(A.presence({ entree: "2026-12-11", sortie: null }, [abs("2026-12-20", "2026-12-26")], "2026-12", "2027-01-01"), { sejour: 21, absent: 5, present: 16 });
  assert.equal(A.presence(occ, [abs("2026-12-20", null)], "2026-12", "2026-12-24").absent, 4);
});
