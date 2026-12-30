import { test } from "node:test";
import assert from "node:assert/strict";
import { _stockageMemoire, ajouteRetour, listeRetours, changeStatut, controleRetour, noteEnvoi } from "../netlify/lib/retours.js";

test("retours : contrôle, numérotation, historique et suivi", async () => {
  _stockageMemoire();
  assert.equal(controleRetour({ type: "Erreur à corriger", zone: "Départ", texte: "court" }).length, 1);
  assert.equal(controleRetour({ type: "Autre", zone: "Ailleurs", texte: "Un texte assez long" }).length, 2);
  const a = await ajouteRetour({ type: "Erreur à corriger", zone: "Départ", texte: "Le départ ne trouve pas le colocataire", bloquant: true }, { nom: "Test", email: "test@exemple.fr" });
  const b = await ajouteRetour({ type: "Amélioration", zone: "Général", texte: "Présélectionner la maison", bloquant: true }, { nom: "Test", email: "test@exemple.fr" });
  assert.equal(a.numero, "RET-001"); assert.equal(b.numero, "RET-002");
  assert.equal(a.bloquant, true); assert.equal(b.bloquant, false, "bloquant seulement pour une erreur");
  await noteEnvoi("RET-001", { envoye: false, motif: "Microsoft 365 pas configuré" });
  const f = await changeStatut("RET-001", "Fait", "Corrigé le 30/12", "admin@exemple.fr");
  assert.equal(f.statut, "Fait"); assert.equal(f.reponse, "Corrigé le 30/12"); assert.equal(f.historique.length, 2);
  assert.equal(f.email.envoye, false);
  const l = await listeRetours();
  assert.equal(l.length, 2);
  await assert.rejects(changeStatut("RET-001", "Inconnu", null, "x"));
});
