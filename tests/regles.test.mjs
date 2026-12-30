import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../app/regles.js";

test("chevauchement : sortie et entrée le même jour autorisées, séjour ouvert bloque tout", () => {
  assert.equal(R.chevauche({ entree: "2027-01-01", sortie: "2027-01-15" }, { entree: "2027-01-15", sortie: null }), false);
  assert.equal(R.chevauche({ entree: "2027-01-01", sortie: "2027-01-15" }, { entree: "2027-01-14", sortie: "2027-01-20" }), true);
  assert.equal(R.chevauche({ entree: "2027-01-01", sortie: null }, { entree: "2030-01-01", sortie: "2030-02-01" }), true);
});
test("disponibilité : occupation exclue et annulée ignorées", () => {
  const occs = [{ id: "a", entree: "2027-02-01", sortie: null }, { id: "b", entree: "2027-01-10", sortie: "2027-01-10", raisons: "Arrivée annulée · x", annulee: true }];
  assert.equal(R.disponibilite(occs, { entree: "2027-01-05", sortie: "2027-01-20" }).libre, true);
  assert.equal(R.disponibilite(occs, { entree: "2027-01-05", sortie: null }).libre, false);
  assert.equal(R.disponibilite(occs, { entree: "2027-01-05", sortie: null }, { exclure: ["a"] }).libre, true);
});
test("durées, délais, prolongations", () => {
  assert.equal(R.finSejour("2027-01-31", "1 mois"), "2027-02-28"); // fin de mois : 31 janvier + 1 mois = 28 février
  assert.equal(R.finSejour("2027-01-04", "2 semaines (14 jours)"), "2027-01-18");
  assert.equal(R.arriveeAuPlusTard("2027-01-04", "Un mois"), "2027-02-04");
  assert.equal(R.arriveeAuPlusTard("2027-01-04", "Date précise"), null);
  assert.equal(R.prolonge("2027-01-18", "+1 semaine"), "2027-01-25");
});
test("résumé de disponibilité", () => {
  assert.equal(R.resumeDispo([], "2027-01-04"), "libre");
  assert.equal(R.resumeDispo([{ entree: "2026-01-01", sortie: null }], "2027-01-04"), "occupée");
  assert.equal(R.resumeDispo([{ entree: "2026-01-01", sortie: "2027-01-20" }, { entree: "2027-02-01", sortie: null }], "2027-01-04"), "libre à partir du 20/01/2027, réservée à partir du 01/02/2027");
});
test("contrôles de saisie et nom de fiche", () => {
  assert.equal(R.nomFiche("martin", "jeanne-marie"), "MARTIN Jeanne-Marie");
  assert.deepEqual(R.controleSejour({ type: "PERMANENT", entree: "2027-01-04" }), []);
  assert.equal(R.controleSejour({ type: "TEST CJ", entree: "2027-01-04" }).length, 1);
  assert.equal(R.controlePersonne({ nom: "X" }).length, 1);
  assert.deepEqual(R.controlePersonne({ seniorId: "s1" }), []);
});

test("un mois s'arrête au dernier jour du mois visé (test réel du 30/12/2026)", () => {
  assert.equal(R.prolonge("2027-03-31", "+1 mois"), "2027-04-30");
  assert.equal(R.arriveeAuPlusTard("2026-12-30", "2 mois"), "2027-02-28");
  assert.equal(R.decale("2028-01-31", 0, 1), "2028-02-29");
  assert.equal(R.decale("2027-01-15", 0, 1), "2027-02-15");
  assert.equal(R.decale("2027-01-31", 7, 0), "2027-02-07");
});
