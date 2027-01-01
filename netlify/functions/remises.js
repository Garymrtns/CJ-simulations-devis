// Remises du mois et absences en cours.
//   GET  /api/remises?mois=AAAA-MM            lignes calculées, présence du mois précédent
//   GET  /api/remises?sejour=<occupation>     absences d'un séjour (module Absence)
//   POST /api/remises { action, mois, ... }
//     preparer : écrit ou met à jour les lignes « À valider » dans AJUSTEMENTS
//     valider  : fige une ligne (montants calculés, ou corrigés avec un commentaire)
//     ximi     : la remise a été saisie dans XIMI
//     rouvrir  : redonne la main sur une ligne validée, pas encore saisie dans XIMI
// Le calcul est toujours refait ici, à partir de Notion, avant d'écrire : l'écran ne fait qu'afficher.
import { autorise } from "../lib/session.js";
import { P, creePage, majPage, option, verifieSchema } from "../lib/notion-app.js";
import { absencesDuSejour, moisDeFacturation, aujourdhui } from "../lib/absences.js";
import { parc } from "./recherche.js";
import * as A from "../../app/remises.js";

const erreur = (texte, status = 422) => Response.json({ erreur: texte }, { status });
const contenu = (l) => JSON.stringify([l.jc, l.js, l.courses, l.services, (l.lignes || []).join("\n"), l.detail]);
const contenuAncien = (a) => JSON.stringify([a.jc, a.js, a.courses, a.services, a.texte, a.detail]);

async function proprietes(l, mois) {
  return {
    Ajustement: P.titre(`${l.nom} · ${A.libelleMois(mois)}`), "Mois facturé": P.date(mois + "-01"), Maison: P.texte(l.maison),
    Régime: P.choix(await option("AJUSTEMENTS", "Régime", l.regime)), OCCUPATION: P.liens([l.occupationId]), SENIORS: P.liens(l.seniors), ABSENCES: P.liens(l.absences.map((a) => a.id)),
    "Jours déduits courses": P.nombre(l.jc), "Jours déduits services": P.nombre(l.js), "Courses calculées": P.nombre(l.courses), "Services calculés": P.nombre(l.services),
    "Détail du calcul": P.texte(l.lignes.join("\n")), "Détail technique": P.texte(JSON.stringify(l.detail)),
  };
}

export default async (req) => {
  const url = new URL(req.url), sejour = url.searchParams.get("sejour");
  const acces = await autorise(req, sejour ? "absence" : "remises");
  if (!acces.ok) return acces.reponse;
  try {
    if (sejour) return Response.json({ absences: (await absencesDuSejour(sejour)).filter((a) => !a.annulee).sort((a, b) => b.depart.localeCompare(a.depart)) });
    const corps = req.method === "POST" ? await req.json().catch(() => null) : null;
    if (req.method === "POST" && !corps) return erreur("Demande illisible", 400);
    const mois = corps ? corps.mois : url.searchParams.get("mois");
    if (!A.estMois(mois)) return erreur("Mois à préciser.", 400);
    const donnees = await moisDeFacturation(mois, parc);
    if (!corps) return Response.json({ ...donnees, aujourdhui: aujourdhui() });

    await verifieSchema(["AJUSTEMENTS"]);
    const courant = aujourdhui().slice(0, 7), modifiable = mois >= A.decaleMois(courant, -1) && mois <= A.decaleMois(courant, 1);
    if (!modifiable) return erreur("Ce mois est seulement consultable.");

    if (corps.action === "preparer") {
      const aFaire = donnees.lignes.filter((l) => l.statut === "À valider" && (!l.ancien || contenu(l) !== contenuAncien(l.ancien)));
      for (const l of aFaire) {
        const props = { ...(await proprietes(l, mois)), "Remise courses": P.nombre(l.courses), "Remise services": P.nombre(l.services), Statut: P.choix(await option("AJUSTEMENTS", "Statut", "À valider")) };
        if (l.ajustementId) await majPage(l.ajustementId, props); else await creePage("AJUSTEMENTS", props);
      }
      return Response.json({ ok: true, ecrites: aFaire.length });
    }

    const l = donnees.lignes.find((x) => x.occupationId === corps.occupationId);
    if (!l) return erreur("Aucune remise à ce nom pour ce mois. Rechargez la page.", 409);

    if (corps.action === "valider") {
      if (l.statut !== "À valider") return erreur("Cette ligne est déjà validée. Rechargez la page.", 409);
      if (l.manque.length) return erreur(`Forfait manquant dans le suivi de facturation : ${l.manque.join(", ")}.`);
      if (corps.courses !== l.courses || corps.services !== l.services) return erreur("Le calcul a changé depuis l'ouverture de la page. Rechargez-la avant de valider.", 409);
      const rc = corps.remiseCourses, rs = corps.remiseServices, commentaire = String(corps.commentaire || "").trim();
      if (![rc, rs].every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 20000)) return erreur("Montant invalide.");
      const corrige = rc !== l.courses || rs !== l.services;
      if (corrige && !commentaire) return erreur("Expliquez en un mot pourquoi le montant calculé est corrigé.");
      if (l.regime === "Ancien contrat" && !corps.confirmeAncien) return erreur("Ancien contrat : confirmez que la règle appliquée est la bonne.");
      const props = { ...(await proprietes(l, mois)), "Remise courses": P.nombre(rc), "Remise services": P.nombre(rs), Commentaire: P.texte(commentaire),
        Statut: P.choix(await option("AJUSTEMENTS", "Statut", "Validé")), "Validé par": P.texte(acces.utilisateur ? acces.utilisateur.nom : ""), "Validé le": P.date(aujourdhui()) };
      if (l.ajustementId) await majPage(l.ajustementId, props); else await creePage("AJUSTEMENTS", props);
      return Response.json({ ok: true });
    }
    if (corps.action === "ximi") {
      if (l.statut !== "Validé") return erreur("Validez la ligne avant de la marquer comme saisie dans XIMI.", 409);
      await majPage(l.ajustementId, { Statut: P.choix(await option("AJUSTEMENTS", "Statut", "Saisi dans XIMI")), "Saisi dans XIMI le": P.date(aujourdhui()) });
      return Response.json({ ok: true });
    }
    if (corps.action === "rouvrir") {
      if (l.statut !== "Validé") return erreur("Seule une ligne validée et pas encore saisie dans XIMI peut être rouverte.", 409);
      if (l.posterieur) return erreur("Un mois plus récent est déjà validé pour cette personne : la correction se fera sur la prochaine facture.", 409);
      await majPage(l.ajustementId, { Statut: P.choix(await option("AJUSTEMENTS", "Statut", "À valider")), "Validé par": P.texte(""), "Validé le": P.date(null) });
      return Response.json({ ok: true });
    }
    return erreur("Action inconnue", 400);
  } catch (e) {
    return erreur(e.message, 502);
  }
};

export const config = { path: "/api/remises" };
