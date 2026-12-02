// netlify/functions/devis.js — V4
// Reçoit la simulation telle que l'application l'a composée (lignes, mentions),
// fabrique le PDF recto (simulation) verso (aides), le dépose dans la colonne « DEVIS PDF »
// et crée la ligne Notion avec un récapitulatif lisible.

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { LOGO_PNG_BASE64 } from "../lib/logo.js";

const NOTION = "https://api.notion.com/v1";
const VERSION = "2025-09-03";
const DS_DEVIS = "2ae70343-bf38-802d-9627-000b5df4e3eb";
const COLONNE_FICHIER = "DEVIS PDF";

const RENVOI_APA = "(**) En cas d'\u00e9ligibilit\u00e9 \u00e0 l'Allocation personnalis\u00e9e d'autonomie (APA), le montant du plan d'aide attribu\u00e9 pourra, sous conditions, \u00eatre d\u00e9duit du forfait d'aide et d'accompagnement. Certaines aides individuelles compl\u00e9mentaires, accessibles dans le cadre du domicile et sous r\u00e9serve d'\u00e9ligibilit\u00e9 (ALS, mutuelles, etc.), peuvent \u00e9galement venir diminuer le reste \u00e0 charge pr\u00e9sent\u00e9 ci-dessus.";

/* ---------------------------------------------------------------- Notion */

async function notion(chemin, corps) {
  const r = await fetch(NOTION + chemin, {
    method: "POST",
    headers: {
      authorization: "Bearer " + process.env.NOTION_TOKEN,
      "Notion-Version": VERSION,
      "content-type": "application/json"
    },
    body: JSON.stringify(corps)
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.message || "Notion " + r.status);
  return data;
}

async function deposeFichier(octets, nomFichier) {
  const objet = await notion("/file_uploads", {
    mode: "single_part", filename: nomFichier, content_type: "application/pdf"
  });
  const form = new FormData();
  form.append("file", new Blob([octets], { type: "application/pdf" }), nomFichier);
  const envoi = await fetch(objet.upload_url, {
    method: "POST",
    headers: { authorization: "Bearer " + process.env.NOTION_TOKEN, "Notion-Version": VERSION },
    body: form
  });
  if (!envoi.ok) throw new Error("envoi refus\u00e9 (" + (await envoi.text()).slice(0, 150) + ")");
  return objet.id;
}

/* -------------------------------------------------------------- outils */

const frDate = iso => iso.split("-").reverse().join("/");

function nomDeFichier(titre, ident, numero) {
  const propre = t => String(t || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${propre(titre)}_${propre(ident)}_${propre(numero)}.pdf`;
}

// Les polices standard du PDF ne couvrent que le jeu Windows-1252 :
// on remplace les rares caractères hors jeu plutôt que de faire échouer la génération.
const sur = t => String(t || "")
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  .replace(/\u2192/g, "->").replace(/[\u202F\u00A0]/g, " ");

// Le logo est embarqué dans le code. La version précédente allait le chercher
// sur le site au moment de la génération, et ce chargement échouait en production.
const LOGO = Uint8Array.from(Buffer.from(LOGO_PNG_BASE64, "base64"));

function decoupe(texte, police, taille, largeur) {
  const lignes = [];
  let courante = "";
  for (const mot of sur(texte).split(" ")) {
    const essai = courante ? courante + " " + mot : mot;
    if (police.widthOfTextAtSize(essai, taille) > largeur && courante) {
      lignes.push(courante); courante = mot;
    } else courante = essai;
  }
  if (courante) lignes.push(courante);
  return lignes;
}

/* ---------------------------------------------------- compatibilité V2 */
// Une application restée en cache sur un téléphone peut encore envoyer l'ancien format
// pendant quelques jours. On le ramène au format V4 plutôt que de refuser la ligne.
function normalise(d) {
  if (d.version === 4) return d;
  return {
    ...d,
    destinataire: [String(d.destinataire || "-")],
    entete: "Détail mensuel",
    pied: d.titre,
    recap: String(d.resume || "").split("\n").filter(Boolean).map(l => {
      const i = l.indexOf(":");
      return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l, ""];
    }),
    forces: /forcé|manuellement/.test(String(d.resume || ""))
  };
}

/* --------------------------------------------------------------- le PDF */

// Verso : une aide par bandeau. En tête, ce qu'elle peut rapporter (chiffre clé) ;
// dessous, les conditions à gauche et la démarche en trois étapes à droite.
const VERSO = {
  titre: "Les aides qui peuvent alléger votre reste à charge",
  // Le recto déduit le crédit d'impôt en séjour permanent, pas en court séjour.
  chapeau: {
    inclus: "Le crédit d'impôt, ouvert à tous, est déjà déduit du reste à charge présenté au recto. L'allocation de logement et l'APA ne le sont pas, car elles dépendent de votre situation personnelle : elles peuvent encore alléger le coût de votre installation dans une maison Chez Jeannette.",
    court: "Ces aides ne sont pas déduites de la simulation de court séjour présentée au recto. Elles dépendent de votre situation personnelle et, pour l'allocation de logement, d'une installation en résidence principale."
  },
  aides: [
    {
      titre: "L'allocation de logement sociale (ALS)",
      qui: "Versée par la Caf, ou par la MSA pour le régime agricole",
      cle: "Une partie du loyer",
      cleSous: "selon vos ressources",
      couvre: "Elle prend en charge une partie de votre loyer. En maison partagée, chaque colocataire la demande pour son propre compte, sur sa part de loyer. Nos maisons n'étant pas conventionnées, c'est l'ALS qui s'applique, et non l'APL.",
      conditions: [
        "Résidence principale, occupée au moins 8 mois par an : les courts séjours n'y ouvrent pas droit.",
        "Ressources des 12 derniers mois sous des plafonds qui dépendent du foyer et de la commune."
      ],
      etapes: [
        "Faites une simulation sur caf.fr (ou msa.fr).",
        "Déposez la demande en ligne dès la signature du contrat, avec l'attestation de loyer que nous vous remettons.",
        "L'aide est versée chaque mois après instruction, comptez environ 5 à 6 semaines."
      ],
      liens: "caf.fr · msa.fr · service-public.gouv.fr/particuliers/vosdroits/F1280"
    },
    {
      titre: "Le crédit d'impôt services à la personne",
      qui: "Accordé par l'administration fiscale, sans condition de ressources ni d'autonomie",
      cle: "50 % du forfait",
      cleSous: "d'accompagnement, dans la limite de plafonds annuels",
      couvre: {
        inclus: "L'État vous rembourse la moitié du forfait d'aide et d'accompagnement payé dans l'année, que vous soyez imposable ou non. Ouvert à tous, il est déjà déduit de votre reste à charge au recto. Le loyer, les charges et les courses n'entrent pas dans le calcul.",
        court: "L'État vous rembourse la moitié du forfait d'aide et d'accompagnement payé dans l'année, que vous soyez imposable ou non. Il n'est pas simulé pour un court séjour. Le loyer, les charges et les courses n'entrent pas dans le calcul."
      },
      conditions: [
        "Dépenses retenues jusqu'à 12 000 € par an, plus 1 500 € par membre du foyer de plus de 65 ans, dans la limite de 15 000 € (20 000 € en cas d'invalidité, sous conditions).",
        "Plafond mensualisé du crédit : 562,50 € par mois pour une personne seule (6 750 € par an), 625 € par mois pour un couple du même foyer fiscal (7 500 € par an).",
        "Les sommes prises en charge par l'APA sont déduites des dépenses retenues."
      ],
      etapes: [
        "Nous vous adressons chaque année l'attestation fiscale.",
        "Reportez son montant sur votre déclaration de revenus, au printemps.",
        "Après une première année, un acompte de 60 % est versé en janvier, le solde à l'été."
      ],
      liens: "impots.gouv.fr/particulier/emploi-domicile · service-public.gouv.fr/particuliers/vosdroits/F12"
    },
    {
      titre: "L'APA à domicile",
      qui: "Allocation personnalisée d'autonomie, versée par le conseil départemental du lieu de résidence",
      cle: "Une partie du forfait",
      cleSous: "d'accompagnement, selon le plan d'aide fixé par le département",
      couvre: "La maison Chez Jeannette étant votre domicile, c'est l'APA à domicile qui s'applique, dans la continuité de ce qui a pu être mis en place chez vous. Le département finance une partie du forfait d'aide et d'accompagnement, selon un plan d'aide établi pour vous, et peut le verser au service d'aide à domicile pour réduire directement votre reste à charge.",
      conditions: [
        "Avoir 60 ans ou plus et résider en France de façon stable et régulière.",
        "Être évalué en perte d'autonomie GIR 1 à 4 (grille AGGIR) par le département.",
        "Pas de condition de ressources, mais une participation financière restant à la charge du senior, selon ses revenus : jusqu'à 90 % du plan d'aide."
      ],
      bareme: { titre: "Plan d'aide maximum par mois au 1er janvier 2026",
        cases: [["GIR 1", "2 080,33 €"], ["GIR 2", "1 682,30 €"], ["GIR 3", "1 215,99 €"], ["GIR 4", "811,52 €"]] },
      etapes: [
        "Déposez la demande auprès du service autonomie du département, en ligne ou par formulaire.",
        "Une visite d'évaluation fixe le GIR et le plan d'aide.",
        "La décision intervient dans un délai de 2 mois."
      ],
      liens: "service-public.gouv.fr/particuliers/vosdroits/F249 · pour-les-personnes-agees.gouv.fr"
    }
  ],
  accompagnement: "Notre équipe vous accompagne dans ces démarches : nous vous remettons l'attestation de loyer pour la Caf et l'attestation fiscale annuelle.",
  avert: "Informations générales à jour au 27 novembre 2026, données à titre indicatif et sous réserve d'évolution de la réglementation. L'éligibilité et le montant de chaque aide sont déterminés par l'organisme qui la verse, au vu de votre situation personnelle."
};

async function fabriquePdf(entree) {
  const d = normalise(entree);
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const italique = await doc.embedFont(StandardFonts.HelveticaOblique);
  const grasItal = await doc.embedFont(StandardFonts.HelveticaBoldOblique);
  const logo = await doc.embedPng(LOGO);

  const LARG = 595.28, HAUT = 841.89;
  const G = 45, D = LARG - 45, L = D - G, BAS = 64;
  const encre = rgb(0.07, 0.07, 0.1), sourdine = rgb(0.42, 0.42, 0.42), gris = rgb(0.25, 0.25, 0.25);
  const pale = rgb(0.48, 0.48, 0.48), clair = rgb(0.95, 0.95, 0.95), trait = rgb(0.85, 0.85, 0.85);
  const indigo = rgb(0.227, 0.176, 0.761);

  let page, y, numPage = 0;
  const pages = [];
  const nouvellePage = () => {
    page = doc.addPage([LARG, HAUT]); pages.push(page); numPage++; y = HAUT - 46;
  };
  // Si le bloc suivant ne tient plus, il passe sur une nouvelle page.
  const place = h => { if (y - h < BAS) nouvellePage(); };

  const texte = (t, x, yy, taille, police, couleur) =>
    page.drawText(sur(t), { x, y: yy, size: taille, font: police, color: couleur || encre });
  const aDroite = (t, xDroit, yy, taille, police, couleur) => {
    const w = police.widthOfTextAtSize(sur(t), taille);
    texte(t, xDroit - w, yy, taille, police, couleur);
  };
  const ajuste = (t, police, depart, plancher, largeur) => {
    let taille = depart;
    while (taille > plancher && police.widthOfTextAtSize(sur(t), taille) > largeur) taille -= 0.5;
    return taille;
  };
  const paragraphe = (t, x, largeur, taille, police, couleur, interligne) => {
    for (const l of decoupe(t, police, taille, largeur)) {
      place(interligne); texte(l, x, y, taille, police, couleur); y -= interligne;
    }
  };

  /* ---------------------------------------------------------- recto */
  nouvellePage();

  // Logo, sans grand titre : le devis s'ouvre sur l'identité de Chez Jeannette.
  page.drawImage(logo, { x: G, y: y - 56, width: 56, height: 56 });
  y -= 74;

  // Numéro et date
  const col2 = G + L * 0.52, lB = L * 0.46;
  texte("Numéro", G, y, 8.5, gras, sourdine);
  texte("Date d'émission :", col2, y, 8.5, gras, sourdine);
  y -= 12;
  texte(d.numero, G, y, 9.5, normal, sourdine);
  texte(frDate(d.emission), col2, y, 9.5, normal, sourdine);
  y -= 22;

  // Encadrés « De » et « A l'intention de », de même hauteur. Une personne par ligne.
  texte("De", G, y, 8.5, normal, sourdine);
  texte("A l'intention de", col2, y, 8.5, normal, sourdine);
  y -= 7;
  const personnes = (d.destinataire || ["-"]).map(sur);
  const tailleDest = personnes.every(p => gras.widthOfTextAtSize(p, 10.5) <= lB - 22) ? 10.5 : 9.5;
  const lignesDest = personnes.flatMap(p => decoupe(p, gras, tailleDest, lB - 22)).slice(0, 4);
  const hB = Math.max(52, 10 + lignesDest.length * 13 + 10);
  page.drawRectangle({ x: G, y: y - hB, width: lB, height: hB, color: clair });
  page.drawRectangle({ x: col2, y: y - hB, width: lB, height: hB, color: clair });
  texte("Chez Jeannette", G + 11, y - 17, 10.5, gras);
  texte("28 rue de Châteaudun", G + 11, y - 30, 8.5, normal, gris);
  texte("75009 PARIS", G + 11, y - 41, 8.5, normal, gris);
  lignesDest.forEach((m, i) => texte(m, col2 + 11, y - 17 - i * 13, tailleDest, gras));
  y -= hB + 26;

  // Objet, et durée pour un court séjour
  texte(d.objet, G, y, ajuste(d.objet, gras, 12.5, 8.5, L), gras);
  y -= 15;
  if (d.duree) { texte(d.duree, G, y, 9, normal, gris); y -= 14; }
  y -= 2;

  // Tableau
  const colM = G + L * 0.72;
  const lignes = [{ libelle: d.entete || "Détail mensuel", montant: "Montants TTC", style: "entete" }, ...d.lignes];
  for (const l of lignes) {
    const h = l.precision ? 27 : 19;
    place(h);
    const bas = y - h;
    const fonce = l.style === "entete" || l.style === "fond";
    if (fonce) page.drawRectangle({ x: G, y: bas, width: L, height: h, color: clair });
    page.drawRectangle({ x: G, y: bas, width: L, height: h, borderColor: trait, borderWidth: 0.7 });
    page.drawLine({ start: { x: colM, y: bas }, end: { x: colM, y }, thickness: 0.7, color: trait });

    const abat = l.style === "abat";
    const police = fonce ? gras : (abat ? italique : normal);
    const couleur = abat ? rgb(0.33, 0.33, 0.33) : encre;
    const retrait = abat ? 18 : 7;
    const taille = abat ? 8.2 : 8.8;
    texte(l.libelle, G + retrait, y - 12.5, ajuste(l.libelle, police, taille, 6.5, colM - G - retrait - 7), police, couleur);
    if (l.precision) texte(l.precision, G + 7, y - 22.5, 7.3, italique, pale);
    aDroite(l.montant, D - 7, y - 12.5, taille, fonce ? gras : normal, couleur);
    y = bas;
  }

  // Couple : part de chacun
  if (d.parPersonne) {
    y -= 15;
    aDroite(d.parPersonne, D, y, 10, gras);
  }
  y -= 20;

  // Frais et dépôt, discrets
  for (const e of d.entree || []) {
    place(13);
    texte(e.libelle, G, y, 9.5, normal, gris);
    aDroite(e.valeur, D, y, 9.5, normal, gris);
    y -= 13;
  }
  y -= 8;

  // Offre
  if (d.offre) {
    const lo = decoupe(d.offre, normal, 8.8, L - 12);
    const hO = 14 + lo.length * 11.5;
    place(hO + 10);
    page.drawRectangle({ x: G, y: y - hO + 10, width: 2.2, height: hO, color: indigo });
    texte("Offre d'ouverture", G + 10, y, 9.3, gras);
    y -= 13;
    for (const l of lo) { texte(l, G + 10, y, 8.8, normal); y -= 11.5; }
    y -= 10;
  }

  // Renvois : (*) seulement en séjour permanent, (**) toujours
  for (const r of [d.renvoi1, RENVOI_APA].filter(Boolean)) {
    paragraphe(r, G, L, 7.3, italique, pale, 9.5);
    y -= 5;
  }
  y -= 6;
  place(28);
  texte(d.texteValidite, G, y, 8.6, italique);
  y -= 13;
  texte("Tarifs sous réserve de la disponibilité de la chambre à la date de réservation définitive.",
    G, y, 8.6, grasItal);

  /* ---------------------------------------------------------- verso */
  nouvellePage();
  const lavande = rgb(0.937, 0.929, 0.988), encreDouce = rgb(0.16, 0.16, 0.2);
  texte(VERSO.titre, G, y, 17, gras);
  y -= 17;
  const inclus = d.creditInclus !== undefined ? Boolean(d.creditInclus) : Boolean(d.renvoi1);
  const selon = v => typeof v === "string" ? v : v[inclus ? "inclus" : "court"];
  paragraphe(selon(VERSO.chapeau), G, L, 8.6, normal, gris, 11);
  y -= 8;

  const TB = 8, IL = 9.8;                 // corps et interligne des bandeaux
  const gauche = G + 30, colW = (D - gauche - 18) / 2, colD = gauche + colW + 18;
  const largeurCle = 150;
  VERSO.aides.forEach((a, n) => {
    // Mesure d'abord, pour garder chaque bandeau d'un seul tenant.
    const lTitre = decoupe(a.titre, gras, 11.5, D - gauche - largeurCle - 12);
    const lCouvre = decoupe(selon(a.couvre), normal, TB, D - gauche);
    const lCond = a.conditions.map(t => decoupe(t, normal, TB, colW - 9));
    const lEtapes = a.etapes.map(t => decoupe(t, normal, TB, colW - 16));
    const hCond = lCond.reduce((s, l) => s + l.length * IL + 3, 0);
    const hEtapes = lEtapes.reduce((s, l) => s + l.length * IL + 3, 0);
    const lCleSous = decoupe(a.cleSous, normal, 7, largeurCle - 16);
    const hEntete = Math.max(lTitre.length * 13.5 + 12, 22 + lCleSous.length * 8.5 + 6);
    const hBareme = a.bareme ? 40 : 0;
    const h = hEntete + 12 + lCouvre.length * IL + 8 + 12 + Math.max(hCond, hEtapes) + hBareme + 12;
    place(h);

    const haut = y;
    // Pastille numérotée
    page.drawCircle({ x: G + 10, y: haut - 8, size: 10, color: indigo });
    const num = String(n + 1);
    texte(num, G + 10 - gras.widthOfTextAtSize(num, 10) / 2, haut - 11.5, 10, gras, rgb(1, 1, 1));
    // Titre et organisme
    lTitre.forEach((l, i) => texte(l, gauche, haut - 11 - i * 13.5, 11.5, gras));
    texte(a.qui, gauche, haut - 11 - lTitre.length * 13.5 + 1, 7.4, normal, sourdine);
    // Chiffre clé
    const hCle = 22 + lCleSous.length * 8.5 + 4;
    page.drawRectangle({ x: D - largeurCle, y: haut - hCle, width: largeurCle, height: hCle, color: lavande });
    page.drawRectangle({ x: D - largeurCle, y: haut - hCle, width: 2.5, height: hCle, color: indigo });
    texte(a.cle, D - largeurCle + 10, haut - 15, ajuste(a.cle, gras, 12, 9, largeurCle - 16), gras, indigo);
    lCleSous.forEach((l, i) => texte(l, D - largeurCle + 10, haut - 27 - i * 8.5, 7, normal, gris));
    y = haut - hEntete - 12;

    // Ce que l'aide couvre
    for (const l of lCouvre) { texte(l, gauche, y, TB, normal, encreDouce); y -= IL; }
    y -= 6;

    // Deux colonnes : conditions | démarche
    const intitule = (t, x) => texte(t.toUpperCase(), x, y, 6.8, gras, indigo);
    intitule("Conditions", gauche); intitule("Démarche", colD);
    y -= 12;
    let yG = y, yD = y;
    lCond.forEach(lignes => {
      page.drawCircle({ x: gauche + 2, y: yG + 2.6, size: 1.3, color: indigo });
      lignes.forEach(l => { texte(l, gauche + 9, yG, TB, normal, encreDouce); yG -= IL; });
      yG -= 3;
    });
    lEtapes.forEach((lignes, i) => {
      page.drawCircle({ x: colD + 5, y: yD + 2.6, size: 5.2, borderColor: indigo, borderWidth: 0.8 });
      const k = String(i + 1);
      texte(k, colD + 5 - gras.widthOfTextAtSize(k, 6.5) / 2, yD + 0.4, 6.5, gras, indigo);
      lignes.forEach(l => { texte(l, colD + 16, yD, TB, normal, encreDouce); yD -= IL; });
      yD -= 3;
    });
    y = Math.min(yG, yD) - 2;
    // Barème en quatre cases, pour que les montants ne soient jamais coupés.
    if (a.bareme) {
      texte(a.bareme.titre, gauche, y, 7.2, gras, gris);
      y -= 6;
      const nb = a.bareme.cases.length, ecart = 6, lc = (D - gauche - ecart * (nb - 1)) / nb;
      a.bareme.cases.forEach(([gir, mt], i) => {
        const x = gauche + i * (lc + ecart);
        page.drawRectangle({ x, y: y - 22, width: lc, height: 22, color: lavande });
        texte(gir, x + 8, y - 14.5, 7.6, gras, indigo);
        aDroite(mt, x + lc - 8, y - 14.5, 8.2, gras, encreDouce);
      });
      y -= 34;
    }
    texte(a.liens, gauche, y, 6.9, normal, pale);
    y -= 10;
    if (n < VERSO.aides.length - 1) {
      page.drawLine({ start: { x: G, y: y + 2 }, end: { x: D, y: y + 2 }, thickness: 0.6, color: trait });
      y -= 9;
    }
  });

  // Accompagnement Chez Jeannette
  y -= 6;
  const lAcc = decoupe(VERSO.accompagnement, normal, 8.4, L - 24);
  const hAcc = 12 + lAcc.length * 10.8 + 6;
  place(hAcc + 20);
  page.drawRectangle({ x: G, y: y - hAcc, width: L, height: hAcc, color: lavande });
  y -= 13;
  for (const l of lAcc) { texte(l, G + 12, y, 8.4, normal, encreDouce); y -= 10.8; }
  y -= 12;
  paragraphe(VERSO.avert, G, L, 6.8, italique, pale, 8.6);

  // Pied de chaque page : nom des personnes et numéro de page.
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: G, y: 52 }, end: { x: D, y: 52 }, thickness: 0.6, color: trait });
    p.drawText(sur(d.pied || ""), { x: G, y: 41, size: 7.3, font: normal, color: rgb(0.6, 0.6, 0.6) });
    const n = String(i + 1), w = normal.widthOfTextAtSize(n, 7.3);
    p.drawText(n, { x: D - w, y: 41, size: 7.3, font: normal, color: rgb(0.6, 0.6, 0.6) });
  });

  return doc.save();
}

/* -------------------------------------------------- corps de la page Notion */
// Une ligne par information, intitulé en gras : lisible dans Notion, sans bloc de code.
function corpsDePage(d) {
  const blocs = [
    { type: "heading_3", heading_3: { rich_text: [{ text: { content: String(d.objet).slice(0, 1900) } }] } }
  ];
  if (d.duree) blocs.push({ type: "paragraph", paragraph: { rich_text: [{ text: { content: d.duree } }] } });
  if (d.forces) {
    blocs.push({ type: "callout", callout: {
      icon: { type: "emoji", emoji: "⚠️" }, color: "red_background",
      rich_text: [{ text: { content: "Montant saisi à la main sur ce devis (crédit d'impôt, frais ou dépôt) : voir les lignes signalées ci-dessous." } }]
    } });
  }
  for (const [intitule, valeur] of (d.recap || []).slice(0, 40)) {
    const force = /forcé|manuellement/.test(String(valeur));
    blocs.push({ type: "bulleted_list_item", bulleted_list_item: { rich_text: [
      { text: { content: sur(intitule) + " : " }, annotations: { bold: true } },
      { text: { content: String(valeur).slice(0, 1800) }, annotations: force ? { color: "red" } : {} }
    ] } });
  }
  return blocs;
}

/* -------------------------------------------------------------- la route */

export default async (req) => {
  if (req.headers.get("x-cle") !== process.env.MOT_DE_PASSE) {
    return Response.json({ erreur: "Accès refusé" }, { status: 401 });
  }
  let brut;
  try { brut = await req.json(); }
  catch { return Response.json({ erreur: "Corps illisible" }, { status: 400 }); }

  if (!brut || !brut.titre || !Array.isArray(brut.lignes) || !brut.chambre || !brut.chambre.maisonPage) {
    return Response.json({ erreur: "Simulation incomplète" }, { status: 400 });
  }
  const d = normalise(brut);

  // 1. Le PDF. Un échec ici ne doit jamais faire perdre la ligne.
  let idFichier = null, nomFichier = null, soucisPdf = null;
  try {
    nomFichier = nomDeFichier(d.titre, d.chambre.ident, d.numero);
    idFichier = await deposeFichier(await fabriquePdf(d), nomFichier);
  } catch (e) { soucisPdf = e.message; }

  // 2. La ligne.
  const proprietes = {
    "": { title: [{ text: { content: d.titre } }] },
    "AIDE": { select: { name: "AIDE " + (d.niveau || 1) } },
    "Statut du devis": { select: { name: "Brouillon" } },
    "\u{1F3E0} Projets immobiliers - HP": { relation: [{ id: d.chambre.maisonPage }] }
  };
  if (d.chambre.selectNotion) proprietes["Chambre"] = { select: { name: d.chambre.selectNotion } };
  if (d.commercialId) proprietes["Emis par"] = { people: [{ id: d.commercialId }] };
  if (idFichier) {
    proprietes[COLONNE_FICHIER] = {
      files: [{ type: "file_upload", file_upload: { id: idFichier }, name: nomFichier }]
    };
  }

  try {
    const p = await notion("/pages", {
      parent: { type: "data_source_id", data_source_id: DS_DEVIS },
      properties: proprietes,
      children: corpsDePage(d)
    });
    return Response.json({
      url: p.url, id: p.id, fichier: nomFichier, pdf: Boolean(idFichier),
      avertissement: soucisPdf
        ? "Ligne créée, mais le PDF n'a pas pu être joint : " + soucisPdf : null
    });
  } catch (e) {
    return Response.json({ erreur: e.message }, { status: 502 });
  }
};

export const config = { path: "/api/devis" };

// Accessible aux tests locaux de mise en page, sans effet sur la route.
export { fabriquePdf, corpsDePage, normalise };
