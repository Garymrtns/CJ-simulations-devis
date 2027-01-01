// Enregistrement des saisies de L'Application dans Notion.
//   POST /api/saisie/<module>   module : prospect, arrivee, modifier-arrivee, transfert, sejour, depart, annulation
//
// Pour chaque saisie, dans cet ordre (Notion n'a pas de transaction) :
//   1. droits (le serveur refuse un module fermé à la personne) et schéma Notion ;
//   2. contrôles complets, dont la disponibilité de la chambre relue juste avant d'écrire ;
//   3. écritures : seniors, occupations, prospects, devis ;
//   4. ligne du journal SAISIES COMMERCIALES ;
//   5. e-mail d'information CODIR, puis son résultat sur la ligne du journal.
// Si Notion cesse de répondre au milieu, la réponse dit ce qui a été créé, le journal passe
// en « Bloquée » et un e-mail « Saisie incomplète » part au CODIR.
import { autorise } from "../lib/session.js";
import { DS, P, notion, creePage, majPage, lit, option, verifieSchema, occupation, occupationsChambre, prochainNumeroOcc, numeroOccDepuisId, requete } from "../lib/notion-app.js";
import { envoieNotification, proprietesJournal } from "../lib/notifications.js";
import { viderCacheParc } from "./recherche.js";
import * as R from "../../app/regles.js";
import { controleAbsence, joursPleins } from "../../app/remises.js";
import { absencesDuSejour } from "../lib/absences.js";

const fr = (d) => (d ? d.split("-").reverse().join("/") : "—");
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const urlPage = (id) => "https://www.notion.so/" + String(id).replace(/-/g, "");

class Refus extends Error {}
const refuse = (erreurs) => { if (erreurs.length) throw new Refus(erreurs.join(" ")); };

/* ------------------------------------------------------------ utilitaires */
async function chambre(id) {
  const p = await notion(`/pages/${id}`);
  const maison = lit(p, "Maison");
  return { id, ident: lit(p, "N° Ident."), numero: lit(p, "N° CH.") || lit(p, "N° Ident."), maison: typeof maison === "string" ? maison : "", libelle: `${typeof maison === "string" ? maison : ""}, ${lit(p, "N° CH.") || lit(p, "N° Ident.")}` };
}
async function controleDispo(chambreId, periode, exclure = []) {
  const occs = (await occupationsChambre(chambreId)).filter((o) => !R.estAnnulee(o));
  const d = R.disponibilite(occs, periode, { exclure });
  if (!d.libre) {
    const c = d.conflits[0];
    throw new Refus(`Chambre déjà prise : séjour ${c.numero || ""} du ${fr(c.entree)}${c.sortie ? " au " + fr(c.sortie) : " sans date de fin"}. Choisissez d'autres dates ou une autre chambre.`);
  }
}
async function pageOcc(id) { return occupation(await notion(`/pages/${id}`)); }
async function nomSenior(id) { return lit(await notion(`/pages/${id}`), "NOM Prénom"); }

/** Crée une fiche senior, ou renvoie la fiche existante (mise à jour du niveau si demandé). */
async function senior(p, suivi) {
  if (p.seniorId) {
    if (p.niveau) await majPage(p.seniorId, { "Niveau AIDE": P.choix(await option("SENIORS", "Niveau AIDE", p.niveau)) });
    return { id: p.seniorId, nom: p.nomComplet || (await nomSenior(p.seniorId)), cree: false };
  }
  const nom = R.nomFiche(p.nom, p.prenom);
  const props = { "NOM Prénom": P.titre(nom) };
  if (p.genre) props["Genre"] = P.choix(await option("SENIORS", "Genre", p.genre));
  if (p.naissance) props["Date Naiss."] = P.date(p.naissance);
  if (p.niveau) props["Niveau AIDE"] = P.choix(await option("SENIORS", "Niveau AIDE", p.niveau));
  const page = await creePage("SENIORS", props);
  suivi.cree.push(`fiche senior ${nom}`);
  return { id: page.id, nom, cree: true };
}

async function creeOccupation({ seniorId, chambreId, type, entree, fin, couple, devisId, devisAncienId }, suivi) {
  let numero = await prochainNumeroOcc();
  const props = {
    "N° OCC": P.titre(numero), SENIORS: P.liens([seniorId]), CHAMBRES: P.liens([chambreId]),
    "Type Séjour": P.choix(await option("OCCUPATIONS", "Type Séjour", type)), "Date Entrée": P.date(entree),
    Couple: P.case(couple),
  };
  if (R.estCourt(type) && fin) { props["Date Sortie"] = P.date(fin); props["Fin immersion / Temp."] = P.date(fin); }
  if (devisId) props["Devis (application)"] = P.liens([devisId]);
  // Ancien devis (DEVIS / SIMULATIONS) : relié par la colonne existante « Simulation (devis) », sans toucher à l'ancienne base.
  if (devisAncienId) props["Simulation (devis)"] = P.liens([devisAncienId]);
  const page = await creePage("OCCUPATIONS", props);
  // Même règle que l'automatisation Notion : le numéro suit l'ID auto. On l'écrit nous-mêmes, la valeur est identique.
  const definitif = numeroOccDepuisId(lit(page, "ID auto"));
  if (definitif && definitif !== numero) { await majPage(page.id, { "N° OCC": P.titre(definitif) }); numero = definitif; }
  suivi.cree.push(`occupation ${numero}`);
  suivi.occCreees.push(page.id);
  return { id: page.id, numero, url: page.url };
}

async function lieConjoints(a, b) {
  if (!a || !b) return;
  await majPage(a, { Conjoint: P.liens([b]) });
  await majPage(b, { Conjoint: P.liens([a]) });
}

/* --------------------------------------------------------------- parcours */
const PARCOURS = {
  /** Ajouter ou mettre à jour un prospect chaud (une fiche par personne). */
  async prospect(d, suivi) {
    const personnes = (d.personnes || []).slice(0, 2);
    refuse([
      ...(personnes.length ? [] : ["Au moins une personne."]),
      ...personnes.flatMap((p) => (p.prospectId ? [] : R.controlePersonne(p))),
      ...((d.chambres || []).length > 2 ? ["Deux chambres visées au maximum."] : []),
      ...(R.CONFIANCE.includes(d.confiance) ? [] : ["Confiance à choisir."]),
      ...(R.TYPES_SEJOUR.includes(d.typeSejour) ? [] : ["Type de séjour envisagé à choisir."]),
    ]);
    const arrivee = d.delai === "Date précise" ? d.arrivee : R.arriveeAuPlusTard(aujourdhui(), d.delai);
    if (!R.estDate(arrivee)) throw new Refus("Date d'arrivée au plus tard à préciser.");
    if (arrivee < aujourdhui()) throw new Refus("La date d'arrivée au plus tard est déjà passée.");
    const sortie = R.estCourt(d.typeSejour) ? (d.duree ? R.finSejour(arrivee, d.duree) : d.sortie) : null;
    // Court séjour : durée type, ou « Autre durée » (date de fin calculée par L'Application).
    if (R.estCourt(d.typeSejour) && !R.estDate(sortie)) throw new Refus("Durée envisagée à préciser.");
    if (sortie && sortie <= arrivee) throw new Refus("La fin estimée doit être après l'arrivée.");
    const couple = personnes.length === 2;
    // Couple dans deux chambres : chaque fiche vise sa propre chambre (personne 1 → chambre 1, personne 2 → chambre 2).
    const deuxChambres = couple && d.deuxChambres && (d.chambres || []).length === 2;
    if (couple && d.deuxChambres && !deuxChambres) throw new Refus("Couple dans deux chambres : choisissez les deux chambres.");
    if (deuxChambres && d.chambres[0] === d.chambres[1]) throw new Refus("Deux chambres différentes pour un couple dans deux chambres.");
    const ids = [], avant = d.avant || null;
    for (const [rang, p] of personnes.entries()) {
      const nom = p.prospectId ? p.titre : R.nomFiche(p.nom, p.prenom);
      const props = {
        Type: P.choix(await option("PROSPECTS", "Type", couple ? "Couple" : "Personne")),
        "Chambres visées": P.liens(deuxChambres ? [d.chambres[rang]] : d.chambres), Confiance: P.choix(await option("PROSPECTS", "Confiance", d.confiance)),
        "Type de séjour envisagé": P.choix(await option("PROSPECTS", "Type de séjour envisagé", d.typeSejour)),
        "Délai annoncé": P.choix(await option("PROSPECTS", "Délai annoncé", d.delai)), "Arrivée au plus tard": P.date(arrivee),
        Durée: P.choix(await option("PROSPECTS", "Durée", R.estCourt(d.typeSejour) ? d.duree : null)), "Sortie estimée": P.date(sortie),
        Devis: P.liens(d.devisId ? [d.devisId] : []), Commentaire: P.texte(d.commentaire),
        "Déjà suivi": P.choix(await option("PROSPECTS", "Déjà suivi", d.dejaSuivi ? "Oui" : "Non")),
      };
      let id;
      if (p.prospectId) { await majPage(p.prospectId, props); id = p.prospectId; }
      else {
        Object.assign(props, { Prospect: P.titre(nom), NOM: P.texte(String(p.nom).toUpperCase()), "Prénom(s)": P.texte(p.prenom), Statut: P.choix(await option("PROSPECTS", "Statut", "Actif")) });
        id = (await creePage("PROSPECTS", props)).id;
        suivi.cree.push(`prospect ${nom}`);
      }
      ids.push({ id, nom });
    }
    if (couple) await lieConjoints(ids[0].id, ids[1].id);
    // Autre prospect déjà positionné sur la chambre : le garder, le recycler ou l'abandonner.
    for (const [pid, decision] of Object.entries(d.autresProspects || {})) {
      if (decision === "À recycler" || decision === "Abandonné") await majPage(pid, { Statut: P.choix(await option("PROSPECTS", "Statut", decision)) });
    }
    const noms = ids.map((x) => x.nom);
    const chambresLib = await Promise.all((d.chambres || []).map(chambre));
    const lignes = [
      ["Personnes", couple ? "Couple, deux fiches reliées" : "Une personne"], ...(deuxChambres ? chambresLib.map((c, i) => ["Chambre " + (i + 1), `${ids[i] ? ids[i].nom : "Personne " + (i + 1)} : ${c.libelle}`]) : [["Chambres visées", chambresLib.map((c) => c.libelle).join(" ou ") || "—"]]),
      ["Confiance", d.confiance], ["Type de séjour", d.typeSejour], ["Arrivée", d.delai === "Date précise" ? "Date précise : " + fr(arrivee) : `${d.delai}, au plus tard le ${fr(arrivee)}`],
      ...(sortie ? [["Fin envisagée", fr(sortie)]] : []), ...(d.devisTitre ? [["Devis repris", d.devisTitre]] : []),
    ];
    return {
      type: personnes.some((p) => p.prospectId) ? "prospect_modifie" : "prospect_cree",
      titre: `${noms.join(" et ")}, ${personnes.some((p) => p.prospectId) ? "prospect chaud mis à jour" : "positionné" + (couple ? "s" : "") + " sur " + (chambresLib[0] ? chambresLib[0].libelle : "une chambre")}`,
      objet: [noms.join(" et "), chambresLib.map((c) => c.maison + ", " + c.numero).join(" / ")],
      lignes: avant ? lignes.map(([k, v]) => ({ champ: k, avant: avant[k] ?? "—", apres: v })) : lignes.map(([k, v]) => ({ champ: k, valeur: v })),
      liens: ids.map((x) => ({ libelle: "Fiche " + x.nom, url: urlPage(x.id) })),
      journal: { "Fiches prospect": P.liens(ids.map((x) => x.id)) },
    };
  },

  /** Faire entrer quelqu'un : fiches seniors, occupations, prospect converti, devis relié. */
  async arrivee(d, suivi) {
    const personnes = (d.personnes || []).slice(0, 2);
    const couple = personnes.length === 2;
    refuse([...(personnes.length ? [] : ["Au moins une personne."]), ...personnes.flatMap((p) => [...R.controlePersonne(p), ...R.controleSejour(p.sejour || {}), ...(p.chambreId ? [] : ["Chambre à choisir."])])]);
    for (const p of personnes) {
      const memeChambre = couple && personnes[0].chambreId === personnes[1].chambreId;
      await controleDispo(p.chambreId, { entree: p.sejour.entree, sortie: R.estCourt(p.sejour.type) ? p.sejour.fin : null });
      if (memeChambre) break; // une seule vérification pour un couple dans la même chambre
    }
    const memeChambre = couple && personnes[0].chambreId === personnes[1].chambreId;
    const seniors = [], occs = [];
    for (const p of personnes) seniors.push(await senior(p, suivi));
    if (couple) await lieConjoints(seniors[0].id, seniors[1].id);
    for (const [i, p] of personnes.entries()) {
      occs.push(await creeOccupation({ seniorId: seniors[i].id, chambreId: p.chambreId, type: p.sejour.type, entree: p.sejour.entree, fin: p.sejour.fin, couple: memeChambre, devisId: d.devisId, devisAncienId: d.devisAncienId }, suivi));
    }
    for (const pid of d.prospectIds || []) await majPage(pid, { Statut: P.choix(await option("PROSPECTS", "Statut", "Converti")) });
    if (d.devisId) await majPage(d.devisId, { Statut: P.choix(await option("DEVIS", "Statut", "Accepté")) });
    const ch = await chambre(personnes[0].chambreId);
    const p0 = personnes[0];
    const aSavoir = [];
    if (personnes.some((p, i) => seniors[i].cree && !p.naissance)) aSavoir.push("Date de naissance pas encore renseignée : à compléter dans la fiche senior.");
    if (couple && !memeChambre) aSavoir.push("Couple dans deux chambres : deux occupations distinctes.");
    return {
      type: "arrivee_creee",
      titre: `${seniors.map((s) => s.nom).join(" et ")} ${couple ? "entrent" : "entre"} à ${ch.libelle}, le ${fr(p0.sejour.entree)}`,
      objet: [seniors.map((s) => s.nom).join(" et "), `${ch.maison}, ${ch.numero}`, fr(p0.sejour.entree)],
      lignes: [
        ...(couple && !memeChambre
          ? await Promise.all(personnes.map(async (p, i) => { const c = await chambre(p.chambreId); return { champ: "Chambre " + (i + 1), valeur: `${seniors[i].nom} : ${c.libelle} (${c.ident})` }; }))
          : [{ champ: "Maison et chambre", valeur: `${ch.libelle} (${ch.ident})` }]), { champ: "Date d'entrée", valeur: fr(p0.sejour.entree) },
        { champ: "Type de séjour", valeur: p0.sejour.type + (R.estCourt(p0.sejour.type) ? ", fin le " + fr(p0.sejour.fin) : "") },
        { champ: "Niveau d'accompagnement", valeur: personnes.map((p) => p.niveau || "inchangé").join(" / ") },
        { champ: "Origine", valeur: d.origine || "Première arrivée sans suivi" },
        { champ: "Occupations", valeur: occs.map((o) => o.numero).join(", ") },
      ],
      aSavoir,
      liens: [...occs.map((o) => ({ libelle: "Occupation " + o.numero, url: o.url || urlPage(o.id) })), ...seniors.map((s) => ({ libelle: "Fiche " + s.nom, url: urlPage(s.id) }))],
      journal: { "Seniors créés ou reliés": P.liens(seniors.map((s) => s.id)), "Occupations créées": P.liens(occs.map((o) => o.id)), "Fiches prospect": P.liens(d.prospectIds || []), "Date d'effet": P.date(p0.sejour.entree) },
    };
  },

  /** Modifier une arrivée prévue (pas encore effective) : date, chambre, type, fin. */
  async "modifier-arrivee"(d, suivi) {
    const o = await pageOcc(d.occupationId);
    if (o.entree <= aujourdhui()) throw new Refus("Cette arrivée a déjà eu lieu : utilisez « Modifier un séjour » ou « Transfert de chambre ».");
    const n = { chambreId: d.chambreId || o.chambres[0], type: d.type || o.type, entree: d.entree || o.entree, fin: d.fin ?? o.fin };
    refuse(R.controleSejour({ type: n.type, entree: n.entree, fin: n.fin }));
    if (n.entree < aujourdhui()) throw new Refus("La nouvelle date d'entrée est déjà passée.");
    const exclure = [o.id, ...(d.conjointOccupationId ? [d.conjointOccupationId] : [])];
    await controleDispo(n.chambreId, { entree: n.entree, sortie: R.estCourt(n.type) ? n.fin : null }, exclure);
    const cible = [o.id, ...(d.conjointOccupationId ? [d.conjointOccupationId] : [])];
    const props = {
      CHAMBRES: P.liens([n.chambreId]), "Type Séjour": P.choix(await option("OCCUPATIONS", "Type Séjour", n.type)), "Date Entrée": P.date(n.entree),
      "Date Sortie": P.date(R.estCourt(n.type) ? n.fin : null), "Fin immersion / Temp.": P.date(R.estCourt(n.type) ? n.fin : null),
    };
    for (const id of cible) { await majPage(id, props); suivi.occModifiees.push(id); }
    const [chAvant, chApres] = await Promise.all([chambre(o.chambres[0]), n.chambreId === o.chambres[0] ? null : chambre(n.chambreId)]);
    const nom = await nomSenior(o.seniors[0]);
    return {
      type: "arrivee_modifiee", titre: `${nom} : arrivée prévue modifiée`, objet: [nom, (chApres || chAvant).libelle, "entrée " + fr(n.entree)],
      lignes: [
        { champ: "Chambre", avant: chAvant.libelle, apres: (chApres || chAvant).libelle }, { champ: "Date d'entrée", avant: fr(o.entree), apres: fr(n.entree) },
        { champ: "Type de séjour", avant: o.type || "—", apres: n.type }, { champ: "Date de fin", avant: fr(o.fin || o.sortie), apres: R.estCourt(n.type) ? fr(n.fin) : "Aucune" },
      ],
      aSavoir: ["Chambre libre sur toute la nouvelle période (vérifié avant l'enregistrement).", ...(d.conjointOccupationId ? ["Le conjoint suit la même modification."] : [])],
      liens: cible.map((id) => ({ libelle: id === o.id ? `Occupation ${o.numero || ""}`.trim() : "Occupation du conjoint", url: urlPage(id) })),
      journal: { "Occupations modifiées": P.liens(cible), "Date d'effet": P.date(n.entree), Raisons: P.texte(d.raison) },
    };
  },

  /** Transfert de chambre : séjour clos (motif Transfert chambre) et nouveau séjour. */
  async transfert(d, suivi) {
    const o = await pageOcc(d.occupationId);
    if (!R.estDate(d.date)) throw new Refus("Date du transfert à préciser.");
    if (d.date <= o.entree) throw new Refus("Le transfert doit avoir lieu après l'entrée.");
    if (d.date < R.decale(aujourdhui(), -30)) throw new Refus("Date du transfert trop ancienne (plus de 30 jours).");
    if (!d.chambreId || d.chambreId === o.chambres[0]) throw new Refus("Choisissez une nouvelle chambre.");
    if (!d.raison) throw new Refus("Raison du transfert à indiquer.");
    const avecConjoint = Boolean(d.conjointOccupationId);
    const type = d.nouveauType || o.type;
    const fin = R.estCourt(type) ? (d.nouvelleFin || o.fin || o.sortie) : null;
    if (R.estCourt(type) && (!fin || fin <= d.date)) throw new Refus("Date de fin du séjour à préciser (après le transfert).");
    // Rejoindre son conjoint : sa propre occupation dans la chambre cible n'est pas un conflit.
    await controleDispo(d.chambreId, { entree: d.date, sortie: fin }, d.rejoindreOccupationId ? [d.rejoindreOccupationId] : []);
    if (d.rejoindreOccupationId) { await majPage(d.rejoindreOccupationId, { Couple: P.case(true) }); suivi.occModifiees.push(d.rejoindreOccupationId); }
    const sources = [o, ...(avecConjoint ? [await pageOcc(d.conjointOccupationId)] : [])];
    const nouvelles = [];
    for (const s of sources) {
      await majPage(s.id, { "Date Sortie": P.date(d.date), "Motif de sortie": P.choix(await option("OCCUPATIONS", "Motif de sortie", "Transfert chambre")), "Raisons de sortie": P.texte("Transfert · " + d.raison) });
      suivi.occModifiees.push(s.id);
      nouvelles.push(await creeOccupation({ seniorId: s.seniors[0], chambreId: d.chambreId, type, entree: d.date, fin, couple: avecConjoint || Boolean(d.rejoindreOccupationId) }, suivi));
    }
    const [chA, chB] = await Promise.all([chambre(o.chambres[0]), chambre(d.chambreId)]);
    const noms = await Promise.all(sources.map((s) => nomSenior(s.seniors[0])));
    return {
      type: "transfert", titre: `${noms.join(" et ")} ${noms.length > 1 ? "changent" : "change"} de chambre le ${fr(d.date)}`,
      objet: [noms.join(" et "), `${chA.ident} → ${chB.ident}`, fr(d.date)],
      lignes: [{ champ: "Chambre", avant: chA.libelle, apres: chB.libelle }, { champ: "Date du transfert", avant: "—", apres: fr(d.date) },
        { champ: "Type de séjour", avant: o.type || "—", apres: type }, { champ: "Personnes concernées", avant: "—", apres: avecConjoint ? "Le couple" : d.rejoindreOccupationId ? "Rejoint son conjoint" : "Une personne" }],
      aSavoir: [`Occupation(s) close(s) au ${fr(d.date)} (motif « Transfert chambre »), nouvelle(s) occupation(s) ${nouvelles.map((x) => x.numero).join(", ")}.`, "Prix à compléter dans le suivi de facturation."],
      liens: nouvelles.map((x) => ({ libelle: "Occupation " + x.numero, url: x.url || urlPage(x.id) })),
      journal: { "Occupations créées": P.liens(nouvelles.map((x) => x.id)), "Occupations modifiées": P.liens(sources.map((s) => s.id)), "Date d'effet": P.date(d.date), Raisons: P.texte(d.raison) },
    };
  },

  /** Modifier un séjour : prolongation (nouvelle fin) ou changement de type. */
  async sejour(d, suivi) {
    const o = await pageOcc(d.occupationId);
    const cible = [o.id, ...(d.conjointOccupationId ? [d.conjointOccupationId] : [])];
    let props, lignes, titre;
    const nom = await nomSenior(o.seniors[0]);
    if (d.nature === "prolongation") {
      if (!R.estCourt(o.type)) throw new Refus("Un séjour permanent n'a pas de date de fin à prolonger.");
      const finAvant = o.fin || o.sortie;
      const fin = d.choix === "date" ? d.fin : R.prolonge(finAvant, d.choix);
      if (!R.estDate(fin) || (finAvant && fin <= finAvant)) throw new Refus("La nouvelle date de fin doit être après la fin actuelle.");
      await controleDispo(o.chambres[0], { entree: o.entree, sortie: fin }, cible);
      props = { "Date Sortie": P.date(fin), "Fin immersion / Temp.": P.date(fin) };
      lignes = [{ champ: "Date de fin", avant: fr(finAvant), apres: fr(fin) }, { champ: "Type de séjour", avant: o.type, apres: o.type }];
      titre = `${nom} : séjour prolongé jusqu'au ${fr(fin)}`;
    } else {
      if (!R.TYPES_SEJOUR.includes(d.type) || d.type === o.type) throw new Refus("Choisissez un nouveau type de séjour.");
      const fin = R.estCourt(d.type) ? d.fin : null;
      if (R.estCourt(d.type) && (!R.estDate(fin) || fin <= o.entree)) throw new Refus("Un court séjour doit avoir une date de fin.");
      await controleDispo(o.chambres[0], { entree: o.entree, sortie: fin }, cible);
      props = { "Type Séjour": P.choix(await option("OCCUPATIONS", "Type Séjour", d.type)), "Date Sortie": P.date(fin), "Fin immersion / Temp.": P.date(fin) };
      lignes = [{ champ: "Type de séjour", avant: o.type || "—", apres: d.type }, { champ: "Date de fin", avant: fr(o.fin || o.sortie), apres: fin ? fr(fin) : "Aucune" }];
      titre = d.type === "PERMANENT" ? `${nom} passe en séjour permanent` : `${nom} : séjour passé en ${d.type}`;
    }
    for (const id of cible) { await majPage(id, props); suivi.occModifiees.push(id); }
    const ch = await chambre(o.chambres[0]);
    return {
      type: "sejour_modifie", titre: `${titre} (${ch.libelle})`, objet: [nom, `${ch.maison}, ${ch.numero}`, d.nature === "prolongation" ? "prolongation" : d.type],
      lignes, aSavoir: ["Même occupation, sans interruption.", ...(d.dateEffet ? ["Date d'effet indiquée : " + fr(d.dateEffet)] : [])],
      liens: cible.map((id) => ({ libelle: id === o.id ? `Occupation ${o.numero || ""}`.trim() : "Occupation du conjoint", url: urlPage(id) })),
      journal: { "Occupations modifiées": P.liens(cible), "Date d'effet": P.date(d.dateEffet || aujourdhui()) },
    };
  },

  /** Départ : date contractuelle de fin de préavis, motif, conjoint. */
  async depart(d, suivi) {
    const o = await pageOcc(d.occupationId);
    if (/^Transfert/.test(o.raisons || "")) throw new Refus("Ce séjour est déjà clos par un transfert : enregistrez le départ sur le séjour de la nouvelle chambre.");
    if (!R.estDate(d.date) || d.date <= o.entree) throw new Refus("Date de départ invalide (après l'entrée).");
    if (!d.confirmePreavis) throw new Refus("Confirmez que la date correspond à la fin du préavis.");
    if (!R.MOTIFS_DEPART.includes(d.motif)) throw new Refus("Motif de départ à choisir.");
    if (d.motif === "Hospitalisation" && !d.chambreRendue) throw new Refus("Hospitalisation : confirmez que la chambre est rendue.");
    const cible = [o.id, ...(d.conjointOccupationId ? [d.conjointOccupationId] : [])];
    for (const id of cible) {
      await majPage(id, { "Date Sortie": P.date(d.date), "Motif de sortie": P.choix(await option("OCCUPATIONS", "Motif de sortie", d.motif)), "Raisons de sortie": P.texte(d.raisons) });
      suivi.occModifiees.push(id);
    }
    const ch = await chambre(o.chambres[0]);
    const nom = await nomSenior(o.seniors[0]);
    return {
      type: "depart", titre: `${nom}${d.conjointOccupationId ? " et son conjoint quittent" : " quitte"} ${ch.libelle} le ${fr(d.date)}`,
      objet: [nom, `${ch.maison}, ${ch.numero}`, fr(d.date)],
      lignes: [{ champ: "Date de sortie", valeur: fr(d.date) + " (fin de préavis confirmée)" }, { champ: "Motif", valeur: d.motif },
        { champ: "Raisons détaillées", valeur: d.raisons ? "Voir la fiche dans Notion" : "—" }, { champ: "Conjoint", valeur: d.conjointOccupationId ? "Part aussi" : "Non concerné" }],
      aSavoir: [`La chambre ${ch.ident} apparaîtra libre à partir du ${fr(d.date)}.`],
      liens: cible.map((id) => ({ libelle: id === o.id ? `Occupation ${o.numero || ""}`.trim() : "Occupation du conjoint", url: urlPage(id) })),
      journal: { "Occupations modifiées": P.liens(cible), "Date d'effet": P.date(d.date), Raisons: P.texte(d.motif) },
    };
  },

  /** Annuler une arrivée prévue : sortie = entrée, raisons « Arrivée annulée », pas d'archivage. */
  async annulation(d, suivi) {
    const o = await pageOcc(d.occupationId);
    if (o.entree <= aujourdhui()) throw new Refus("Cette arrivée a déjà eu lieu : utilisez « Départ ».");
    if (!d.raison) throw new Refus("Raison de l'annulation à indiquer.");
    if (d.devenirProspect && !["À recycler", "Abandonné"].includes(d.devenirProspect)) throw new Refus("Devenir du prospect inconnu.");
    const cible = [o.id, ...(d.conjointOccupationId ? [d.conjointOccupationId] : [])];
    for (const id of cible) {
      await majPage(id, { "Date Sortie": P.date(o.entree), "Raisons de sortie": P.texte("Arrivée annulée · " + d.raison) });
      suivi.occModifiees.push(id);
    }
    const nomP = await nomSenior(o.seniors[0]);
    // Prospect d'origine : celui indiqué, sinon la fiche « Converti » au même nom.
    const prospects = d.prospectIds && d.prospectIds.length ? d.prospectIds
      : (await requete("PROSPECTS", { and: [{ property: "Prospect", title: { equals: nomP } }, { property: "Statut", select: { equals: "Converti" } }] }, undefined, 5)).map((p) => p.id);
    d.prospectIds = prospects;
    for (const pid of prospects) if (d.devenirProspect) await majPage(pid, { Statut: P.choix(await option("PROSPECTS", "Statut", d.devenirProspect)) });
    for (const did of d.devisIds || o.devis || []) await majPage(did, { Statut: P.choix(await option("DEVIS", "Statut", "Refusé")) });
    const ch = await chambre(o.chambres[0]);
    const nom = await nomSenior(o.seniors[0]);
    return {
      type: "annulation", titre: `Arrivée de ${nom} à ${ch.libelle} annulée`, objet: [nom, `${ch.maison}, ${ch.numero}`, "prévue le " + fr(o.entree)],
      lignes: [{ champ: "Arrivée prévue", valeur: `${fr(o.entree)}, ${ch.libelle} (${ch.ident})` }, { champ: "Occupations", valeur: "Annulées (conservées dans Notion)" },
        { champ: "Devenir du prospect", valeur: d.devenirProspect || "—" }, { champ: "Raison", valeur: "Voir le journal dans Notion" }],
      aSavoir: [`La chambre ${ch.ident} redevient disponible à partir du ${fr(o.entree)}.`],
      liens: cible.map((id) => ({ libelle: id === o.id ? `Occupation ${o.numero || ""}`.trim() : "Occupation du conjoint", url: urlPage(id) })),
      journal: { "Occupations modifiées": P.liens(cible), "Fiches prospect": P.liens(d.prospectIds || []), "Date d'effet": P.date(o.entree), Raisons: P.texte(d.raison) },
    };
  },

  /**
   * Absence d'un colocataire : création, puis retour, correction ou annulation de la même absence.
   * Le motif (donnée de santé en cas d'hospitalisation) reste dans la base ABSENCES : ni journal, ni e-mail.
   */
  async absence(d, suivi, auteur) {
    const ids = [d.occupationId, d.absenceId ? null : d.conjointOccupationId].filter(Boolean);
    refuse(ids.length ? [] : ["Choisissez d'abord le colocataire."]);
    const saisie = { id: d.absenceId || null, motif: d.motif, depart: d.depart, retour: d.retour || null };
    const sejours = [];
    // Tous les contrôles avant la première écriture (couple : les deux séjours).
    for (const id of ids) {
      const o = await pageOcc(id);
      const autres = await absencesDuSejour(id);
      const avant = d.absenceId ? autres.find((a) => a.id === d.absenceId) : null;
      if (d.absenceId && !avant) throw new Refus("Cette absence n'est pas rattachée à ce séjour.");
      if (avant && avant.annulee) throw new Refus("Cette absence est déjà annulée.");
      if (!d.annuler) refuse(controleAbsence(saisie, o, autres));
      sejours.push({ o, avant, nom: o.seniors[0] ? await nomSenior(o.seniors[0]) : o.numero, maison: o.chambres[0] ? (await chambre(o.chambres[0])).libelle : "" });
    }
    const statut = d.annuler ? "Annulée" : saisie.retour && saisie.retour <= aujourdhui() ? "Terminée" : "En cours";
    const liens = [];
    for (const s of sejours) {
      const props = d.annuler ? { Statut: P.choix(await option("ABSENCES", "Statut", statut)) } : {
        Absence: P.titre(`${s.nom} · ${fr(saisie.depart)}`), Motif: P.choix(await option("ABSENCES", "Motif", saisie.motif)),
        "Dernier jour présent": P.date(saisie.depart), "Jour de retour": P.date(saisie.retour), Statut: P.choix(await option("ABSENCES", "Statut", statut)), Commentaire: P.texte(d.commentaire),
      };
      let page;
      if (s.avant) page = await majPage(s.avant.id, props);
      else {
        page = await creePage("ABSENCES", { ...props, OCCUPATION: P.liens([s.o.id]), SENIORS: P.liens(s.o.seniors), "Saisi par": P.texte(auteur.nom) });
        suivi.cree.push(`absence ${s.nom}`);
      }
      liens.push({ libelle: sejours.length > 1 ? `Absence ${s.nom}` : "Absence", url: page.url });
    }
    const noms = sejours.map((s) => s.nom).join(" et "), verbe = d.annuler ? "annulée" : d.absenceId ? "mise à jour" : "enregistrée";
    const jours = joursPleins(/** @type {any} */ (saisie));
    return {
      type: "absence", sansEmail: true, titre: `${noms} : absence ${verbe}` + (d.annuler ? "" : saisie.retour ? `, ${jours} jour${jours > 1 ? "s" : ""} plein${jours > 1 ? "s" : ""}` : ", retour à compléter"),
      objet: [noms, sejours[0].maison, verbe], lignes: [], liens,
      journal: { "Seniors créés ou reliés": P.liens(sejours.flatMap((s) => s.o.seniors)), "Occupations modifiées": P.liens(ids), "Date d'effet": P.date(saisie.depart || null) },
    };
  },
};

const BASES = { prospect: ["PROSPECTS"], arrivee: ["SENIORS", "OCCUPATIONS", "PROSPECTS", "DEVIS"], "modifier-arrivee": ["OCCUPATIONS"], transfert: ["OCCUPATIONS"], sejour: ["OCCUPATIONS"], depart: ["OCCUPATIONS"], annulation: ["OCCUPATIONS", "PROSPECTS", "DEVIS"], absence: ["OCCUPATIONS", "ABSENCES"] };
const LIBELLES = { prospect: "Prospect chaud", arrivee: "Nouvelle arrivée", "modifier-arrivee": "Modification d'arrivée", transfert: "Transfert de chambre", sejour: "Modification de séjour", depart: "Départ", annulation: "Annulation d'arrivée", absence: "Absence" };

export default async (req) => {
  const module = new URL(req.url).pathname.split("/").pop();
  if (!PARCOURS[module]) return Response.json({ erreur: "Module inconnu" }, { status: 404 });
  if (req.method !== "POST") return Response.json({ erreur: "Méthode non autorisée" }, { status: 405 });
  const acces = await autorise(req, module);
  if (!acces.ok) return acces.reponse;
  const auteur = acces.utilisateur ? { nom: acces.utilisateur.nom, email: acces.utilisateur.email } : { nom: "L'Application" };
  let d;
  try { d = await req.json(); } catch { return Response.json({ erreur: "Saisie illisible" }, { status: 400 }); }

  const suivi = { cree: [], occCreees: [], occModifiees: [] };
  let resultat;
  try {
    await verifieSchema([...BASES[module], "SAISIES"]);
    resultat = await PARCOURS[module](d, suivi, auteur);
  } catch (e) {
    if (e instanceof Refus || (e.name === "ValeurInconnue" && !suivi.cree.length && !suivi.occModifiees.length)) return Response.json({ erreur: e.message }, { status: 422 });
    // Échec en cours d'écriture : on dit ce qui existe déjà, au CODIR et à l'écran.
    const deja = [...suivi.cree, ...suivi.occModifiees.map(() => "occupation modifiée")];
    if (deja.length) {
      const j = await creePage("SAISIES", { Saisie: P.titre(`${LIBELLES[module]} · INCOMPLÈTE · ${auteur.nom}`), "Statut saisie": P.choix({ name: "Bloquée" }), "Message contrôle": P.texte(e.message), "Occupations créées": P.liens(suivi.occCreees), "Occupations modifiées": P.liens(suivi.occModifiees) }).catch(() => null);
      await envoieNotification({ type: "saisie_incomplete", titre: `${LIBELLES[module]} : enregistrement interrompu`, objet: [LIBELLES[module], "à vérifier"], auteur, quand: new Date().toISOString(),
        lignes: deja.map((x) => ({ champ: "Déjà enregistré", valeur: x })), aSavoir: ["Notion a cessé de répondre pendant l'enregistrement : " + e.message, "À faire : vérifier dans Notion et compléter à la main, ou relancer la saisie après vérification."], liens: j ? [{ libelle: "Journal", url: j.url }] : [] });
    }
    return Response.json({ erreur: deja.length ? "Enregistrement interrompu. Déjà créé : " + deja.join(", ") + ". Le CODIR est prévenu ; vérifiez dans Notion avant de recommencer." : "Notion indisponible, rien n'a été enregistré : " + e.message, partiel: deja }, { status: 502 });
  }

  if (!resultat.sansEmail) await viderCacheParc().catch(() => {});
  // Journal, puis e-mail CODIR, puis résultat de l'envoi sur la ligne du journal.
  let journal = null;
  try {
    journal = await creePage("SAISIES", { Saisie: P.titre(`${LIBELLES[module]} · ${resultat.objet.filter(Boolean).join(" · ")} · ${auteur.nom}`), "Statut saisie": P.choix(await option("SAISIES", "Statut saisie", "Traitée")), ...resultat.journal });
  } catch (e) { resultat.aSavoir = [...(resultat.aSavoir || []), "Ligne du journal non écrite : " + e.message]; }
  const numero = journal ? lit(journal, "N° saisie") : null;
  const notif = resultat.sansEmail ? { envoye: false, motif: "pas d'e-mail pour ce type de saisie", sansEmail: true }
    : await envoieNotification({ type: resultat.type, titre: resultat.titre, objet: resultat.objet, auteur, quand: new Date().toISOString(), lignes: resultat.lignes, aSavoir: resultat.aSavoir, liens: [...resultat.liens, ...(journal ? [{ libelle: "Journal", url: journal.url }] : [])], numeroSaisie: numero ? "S-" + String(numero).padStart(4, "0") : undefined });
  if (journal) await majPage(journal.id, proprietesJournal(notif)).catch(() => {});
  return Response.json({ ok: true, titre: resultat.titre, liens: resultat.liens, journal: journal && journal.url, notifCodir: notif });
};

export const config = { path: "/api/saisie/*" };
