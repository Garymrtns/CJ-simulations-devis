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

const RENVOI_APA = "(**) En cas d'\u00e9ligibilit\u00e9 \u00e0 l'Allocation personnalis\u00e9e d'autonomie (APA), le montant du plan d'aide attribu\u00e9 pourra, sous conditions, \u00eatre d\u00e9duit du forfait d'aide et d'accompagnement. Certaines aides individuelles compl\u00e9mentaires, accessibles dans le cadre du domicile et sous r\u00e9serve d'\u00e9ligibilit\u00e9 (APL, mutuelles, etc.), peuvent \u00e9galement venir diminuer le reste \u00e0 charge pr\u00e9sent\u00e9 ci-dessus.";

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

const VERSO = {
  titre: "Les aides qui peuvent alléger votre reste à charge",
  chapeau: "Trois dispositifs publics peuvent réduire le coût de votre installation dans une maison Chez Jeannette. Ils ne sont pas déduits de la simulation au recto, car ils dépendent de votre situation personnelle. Notre équipe vous accompagne dans les démarches.",
  aides: [
    {
      titre: "L'aide au logement (APL ou ALS)",
      qui: "Versée par la Caf, ou par la MSA pour les personnes relevant du régime agricole",
      blocs: [
        ["Ce qu'elle couvre", ["Une partie de votre loyer. En maison partagée, chaque colocataire fait sa propre demande, sur la base de sa part de loyer. L'APL s'applique aux logements conventionnés, l'ALS dans les autres cas : les deux ne se cumulent pas."]],
        ["Conditions", [
          "• Le logement doit être votre résidence principale, occupée au moins 8 mois par an. Les courts séjours n'y ouvrent donc pas droit.",
          "• Vos ressources des 12 derniers mois doivent rester sous des plafonds qui dépendent de la composition du foyer et de la commune du logement."]],
        ["Comment l'activer", ["Faites une simulation puis votre demande en ligne sur le site de la Caf (ou de la MSA), dès la signature de votre contrat. Nous vous remettons l'attestation de loyer à joindre au dossier. L'aide est versée chaque mois après instruction, comptez environ 5 à 6 semaines."]]
      ],
      liens: "Simulation et demande : caf.fr · msa.fr — Conditions : service-public.gouv.fr/particuliers/vosdroits/F12006"
    },
    {
      titre: "Le crédit d'impôt services à la personne",
      qui: "Accordé par l'administration fiscale, sans condition de ressources ni d'autonomie",
      blocs: [
        ["Ce qu'il couvre", ["50 % des dépenses d'aide et d'accompagnement à domicile payées dans l'année (forfait d'accompagnement). Le loyer, les charges et les courses n'y ouvrent pas droit. Il est remboursé même si vous n'êtes pas imposable."]],
        ["Plafonds", ["Dépenses retenues dans la limite de 12 000 € par an, majorés de 1 500 € par membre du foyer âgé de plus de 65 ans, sans dépasser 15 000 € (20 000 € en cas d'invalidité, sous conditions). Soit au plus 6 750 € de crédit par an pour une personne seule de plus de 65 ans, et 7 500 € pour un couple en foyer fiscal commun. Les sommes prises en charge par l'APA sont déduites des dépenses retenues."]],
        ["Comment l'activer", ["Déclarez chaque printemps, sur votre déclaration de revenus, le montant figurant sur l'attestation fiscale annuelle que nous vous adressons. Après une première année, un acompte de 60 % est versé en janvier, le solde à l'été."]]
      ],
      liens: "Règles et démarches : impots.gouv.fr/particulier/emploi-domicile · service-public.gouv.fr/particuliers/vosdroits/F12"
    },
    {
      titre: "L'allocation personnalisée d'autonomie (APA)",
      qui: "Versée par le conseil départemental du lieu de résidence",
      blocs: [
        ["Ce qu'elle couvre", ["Une partie du forfait d'aide et d'accompagnement, selon un plan d'aide personnalisé établi par le département. Elle peut être versée directement au service d'aide à domicile."]],
        ["Conditions", [
          "• Avoir 60 ans ou plus et résider en France de façon stable et régulière.",
          "• Être évalué en perte d'autonomie GIR 1 à 4 (grille AGGIR) par l'équipe médico-sociale du département.",
          "• Pas de condition de ressources, mais une participation financière restant à la charge du senior, qui varie selon ses revenus : jusqu'à 90 % du plan d'aide pour les revenus les plus élevés.",
          "Plan d'aide maximum au 1er janvier 2026 : GIR 1 : 2 080,33 € · GIR 2 : 1 682,30 € · GIR 3 : 1 215,99 € · GIR 4 : 811,52 € par mois"]],
        ["Comment l'activer", ["Déposez la demande auprès du service autonomie de votre département, en ligne si le département le propose ou par formulaire. Une visite d'évaluation fixe le GIR et le plan d'aide. La décision intervient dans un délai de 2 mois."]]
      ],
      liens: "Conditions et demande : service-public.gouv.fr/particuliers/vosdroits/F249 · pour-les-personnes-agees.gouv.fr"
    }
  ],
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
  texte(VERSO.titre, G, y, 16, gras);
  y -= 18;
  paragraphe(VERSO.chapeau, G, L, 9, normal, gris, 12);
  y -= 8;

  const colDt = 92;                 // colonne des intitulés
  const lDd = L - 18 - colDt - 10;  // largeur du texte à droite
  for (const a of VERSO.aides) {
    // Mesure d'abord, pour dessiner l'encadré à la bonne hauteur.
    const contenus = a.blocs.map(([dt, dds]) => [dt, dds.map(t => decoupe(t, normal, 8.4, lDd))]);
    const hContenu = contenus.reduce((s, [, dds]) => s + dds.reduce((x, l) => x + l.length * 10.6, 0) + 4, 0);
    const lignesLiens = decoupe(a.liens, normal, 7.6, L - 24);
    const h = 12 + 14 + 12 + hContenu + 8 + lignesLiens.length * 9.5 + 6;
    place(h + 10);

    const haut = y;
    page.drawRectangle({ x: G, y: haut - h, width: L, height: h, borderColor: trait, borderWidth: 0.7 });
    page.drawRectangle({ x: G, y: haut - h, width: 3, height: h, color: indigo });
    y -= 17;
    texte(a.titre, G + 12, y, 11, gras);
    y -= 12;
    texte(a.qui, G + 12, y, 7.8, normal, sourdine);
    y -= 14;
    for (const [dt, dds] of contenus) {
      texte(dt, G + 12, y, 8.4, gras, indigo);
      for (const bloc of dds) for (const l of bloc) { texte(l, G + 12 + colDt + 10, y, 8.4, normal, rgb(0.13, 0.13, 0.13)); y -= 10.6; }
      y -= 4;
    }
    y -= 2;
    page.drawLine({ start: { x: G + 12, y: y + 6 }, end: { x: D - 12, y: y + 6 }, thickness: 0.5, color: trait, dashArray: [2, 2] });
    y -= 4;
    for (const l of lignesLiens) { texte(l, G + 12, y, 7.6, normal, gris); y -= 9.5; }
    y = haut - h - 10;
  }
  y -= 2;
  paragraphe(VERSO.avert, G, L, 7.2, italique, pale, 9.2);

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
