// netlify/functions/devis.js — V2
// Reçoit la simulation telle que l'application l'a composée (lignes, mentions),
// fabrique le PDF, le dépose dans la colonne « DEVIS PDF » et crée la ligne Notion.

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

/* --------------------------------------------------------------- le PDF */

async function fabriquePdf(d) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  const italique = await doc.embedFont(StandardFonts.HelveticaOblique);
  const grasItal = await doc.embedFont(StandardFonts.HelveticaBoldOblique);

  const G = 45, D = 595.28 - 45, L = D - G;
  const encre = rgb(0.07, 0.07, 0.1), sourdine = rgb(0.42, 0.42, 0.42);
  const pale = rgb(0.48, 0.48, 0.48), clair = rgb(0.95, 0.95, 0.95), trait = rgb(0.85, 0.85, 0.85);
  let y = 795;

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

  // Titre
  texte(d.titre, G, y, ajuste(d.titre, gras, 20, 12, L), gras);
  y -= 30;

  // Logo
  const logo = await doc.embedPng(LOGO);
  page.drawImage(logo, { x: G, y: y - 50, width: 50, height: 50 });
  y -= 62;

  // Numéro et date
  const col2 = G + L * 0.52;
  texte("Num\u00e9ro", G, y, 8.5, gras, sourdine);
  texte("Date d'\u00e9mission :", col2, y, 8.5, gras, sourdine);
  y -= 12;
  texte(d.numero, G, y, 9.5, normal, sourdine);
  texte(frDate(d.emission), col2, y, 9.5, normal, sourdine);
  y -= 22;

  // Encadrés. Un couple au nom composé peut demander trois lignes : l'encadré grandit.
  texte("De", G, y, 8.5, normal, sourdine);
  texte("A l'intention de", col2, y, 8.5, normal, sourdine);
  y -= 7;
  const lB = L * 0.46;
  const dest = sur(d.destinataire);
  const tailleDest = gras.widthOfTextAtSize(dest, 10.5) <= lB - 22 ? 10.5 : 9.5;
  const lignesDest = decoupe(dest, gras, tailleDest, lB - 22).slice(0, 4);
  const hB = Math.max(48, 14 + lignesDest.length * 12.5 + 8);
  page.drawRectangle({ x: G, y: y - hB, width: lB, height: hB, color: clair });
  page.drawRectangle({ x: col2, y: y - hB, width: lB, height: hB, color: clair });
  texte("Chez Jeannette", G + 11, y - 17, 10.5, gras);
  texte("28 rue de Ch\u00e2teaudun", G + 11, y - 30, 8.5, normal, sourdine);
  texte("75009 PARIS", G + 11, y - 41, 8.5, normal, sourdine);
  lignesDest.forEach((m, i) => texte(m, col2 + 11, y - 17 - i * 12.5, tailleDest, gras));
  if (lignesDest.length === 1) texte("-", col2 + 11, y - 30, 8.5, normal, sourdine);
  y -= hB + 24;

  // Objet
  texte(d.objet, G, y, ajuste(d.objet, gras, 12.5, 9, L), gras);
  y -= 16;

  // Tableau
  const colM = G + L * 0.72;
  const lignes = [{ libelle: "D\u00e9tail mensuel", montant: "Montants TTC", style: "entete" }, ...d.lignes];
  for (const l of lignes) {
    const h = l.precision ? 27 : 19;
    const bas = y - h;
    if (l.style) page.drawRectangle({ x: G, y: bas, width: L, height: h, color: clair });
    page.drawRectangle({ x: G, y: bas, width: L, height: h, borderColor: trait, borderWidth: 0.7 });
    page.drawLine({ start: { x: colM, y: bas }, end: { x: colM, y }, thickness: 0.7, color: trait });

    const police = l.style ? gras : normal;
    const tailleLib = ajuste(l.libelle, police, 8.8, 7, colM - G - 14);
    texte(l.libelle, G + 7, y - 12.5, tailleLib, police);
    if (l.precision) texte(l.precision, G + 7, y - 22.5, 7.3, italique, pale);
    aDroite(l.montant, D - 7, y - 12.5, 8.8, police);
    y = bas;
  }
  y -= 18;

  // Frais et dépôt, discrets
  for (const e of d.entree || []) {
    texte(e.libelle, G, y, 9.5, normal, rgb(0.25, 0.25, 0.25));
    aDroite(e.valeur, D, y, 9.5, normal, rgb(0.25, 0.25, 0.25));
    y -= 13;
  }
  y -= 8;

  // Offre
  if (d.offre) {
    const lo = decoupe(d.offre, normal, 8.8, L - 12);
    const hO = 14 + lo.length * 11.5;
    page.drawRectangle({ x: G, y: y - hO + 10, width: 2.2, height: hO, color: rgb(0.23, 0.18, 0.76) });
    texte("Offre d'ouverture", G + 10, y, 9.3, gras);
    y -= 13;
    for (const l of lo) { texte(l, G + 10, y, 8.8, normal); y -= 11.5; }
    y -= 10;
  }

  // Renvois
  for (const r of [d.renvoi1, RENVOI_APA]) {
    for (const l of decoupe(r, italique, 7.3, L)) { texte(l, G, y, 7.3, italique, pale); y -= 9.5; }
    y -= 5;
  }
  y -= 6;
  texte(d.texteValidite, G, y, 8.6, italique);
  y -= 13;
  texte("Tarifs sous r\u00e9serve de la disponibilit\u00e9 de la chambre \u00e0 la date de r\u00e9servation d\u00e9finitive.",
    G, y, 8.6, grasItal);

  // Pied
  page.drawLine({ start: { x: G, y: 52 }, end: { x: D, y: 52 }, thickness: 0.6, color: trait });
  texte(d.titre, G, 41, 7.3, normal, rgb(0.6, 0.6, 0.6));
  aDroite("1", D, 41, 7.3, normal, rgb(0.6, 0.6, 0.6));

  return doc.save();
}

/* -------------------------------------------------------------- la route */

export default async (req) => {
  if (req.headers.get("x-cle") !== process.env.MOT_DE_PASSE) {
    return Response.json({ erreur: "Acc\u00e8s refus\u00e9" }, { status: 401 });
  }
  let d;
  try { d = await req.json(); }
  catch { return Response.json({ erreur: "Corps illisible" }, { status: 400 }); }

  if (!d || !d.titre || !Array.isArray(d.lignes) || !d.chambre || !d.chambre.maisonPage) {
    return Response.json({ erreur: "Simulation incompl\u00e8te" }, { status: 400 });
  }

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

  // Corps de page : l'objet puis le résumé, une ligne par paragraphe.
  const contenu = [
    { type: "heading_2", heading_2: { rich_text: [{ text: { content: d.objet } }] } },
    ...String(d.resume || "").split("\n").filter(Boolean).slice(0, 40).map(l => ({
      type: "paragraph",
      paragraph: { rich_text: [{ text: { content: l.slice(0, 1900) }, annotations: { code: true } }] }
    }))
  ];

  try {
    const p = await notion("/pages", {
      parent: { type: "data_source_id", data_source_id: DS_DEVIS },
      properties: proprietes,
      children: contenu
    });
    return Response.json({
      url: p.url, id: p.id, fichier: nomFichier, pdf: Boolean(idFichier),
      avertissement: soucisPdf
        ? "Ligne cr\u00e9\u00e9e, mais le PDF n'a pas pu \u00eatre joint : " + soucisPdf : null
    });
  } catch (e) {
    return Response.json({ erreur: e.message }, { status: 502 });
  }
};

export const config = { path: "/api/devis" };

// Accessible aux tests locaux de mise en page, sans effet sur la route.
export { fabriquePdf };
