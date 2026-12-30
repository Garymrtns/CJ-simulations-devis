import { autorise, lisSession, configAuth } from "../lib/session.js";
// netlify/functions/devis.js — V4
// Reçoit la simulation telle que l'application l'a composée (lignes, mentions),
// fabrique le PDF recto (simulation) verso (aides), le dépose dans la colonne « DEVIS PDF »
// et crée la ligne Notion avec un récapitulatif lisible.

import { envoieNotification } from "../lib/notifications.js";
import { saisieDepuisDevis } from "../lib/notif-devis.js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { LOGO_PNG_BASE64 } from "../lib/logo.js";

const NOTION = "https://api.notion.com/v1";
const VERSION = "2025-09-03";
// Base DEVIS de L'Application (créée le 29/12/2026). L'ancienne base DEVIS / SIMULATIONS
// (2ae70343-bf38-802d-9627-000b5df4e3eb) reste celle du simulateur en production jusqu'à la bascule.
const DS_DEVIS = process.env.NOTION_DS_DEVIS || "44570343-bf38-81ee-89ad-000bc4dce927";
const COLONNE_FICHIER = "PDF";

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

// Page des aides : un bandeau de titre, puis une carte par aide (icône, titre,
// sous-titre, trois lignes étiquetées). Séjour permanent seulement.
const VERSO = {
  titre: "Les aides financières",
  sousTitre: "pour alléger votre reste à charge en maison partagée",
  chapeau: "Trois dispositifs cumulables. Le crédit d'impôt, ouvert à tous, est déjà déduit au recto ; l'aide au logement et l'APA à domicile dépendent de votre situation et peuvent encore réduire votre reste à charge.",
  aides: [
    { icone: "ci", titre: "Crédit d'impôt de 50 %", sous: "Sur votre forfait d'accompagnement · déjà déduit au recto",
      lignes: [["Pour qui ?", "Tous, imposables ou non, sans condition de ressources ni d'autonomie."],
               ["Combien ?", "50 % du forfait, dans la limite de 562,50 € par mois pour une personne seule et de 625 € par mois pour un couple du même foyer fiscal."],
               ["Démarche :", "chaque printemps, reportez sur votre déclaration de revenus le montant de l'attestation fiscale que nous vous adressons. Dès la deuxième année, un acompte de 60 % est versé en janvier."]] },
    { icone: "maison", titre: "Aide au logement (APL ou ALS)", sous: "Sur votre loyer",
      lignes: [["Pour qui ?", "Chaque colocataire éligible, pour sa part de loyer, selon ses ressources, dans sa résidence principale (au moins 8 mois par an)."],
               ["Qui la verse ?", "La Caf, ou la MSA pour le régime agricole."],
               ["Démarche :", "simulation puis demande sur caf.fr (ou msa.fr) dès la signature du contrat, avec l'attestation de loyer que nous vous remettons. Versement environ 5 à 6 semaines après."]] },
    { icone: "coeur", titre: "APA à domicile", sous: "Sur votre forfait d'accompagnement",
      lignes: [["Pour qui ?", "Les personnes de 60 ans et plus, évaluées en GIR 1 à 4, dans la continuité de ce qui a pu être mis en place chez vous. Une participation reste à votre charge selon vos revenus."],
               ["Qui la verse ?", "Le conseil départemental, soit à vous, qui réglez ensuite les factures du service autonomie à domicile (SAD), soit directement au SAD pour la part prévue au plan d'aide : vous ne réglez alors que votre éventuel reste à charge."],
               ["Démarche :", "demande auprès du service autonomie du département, puis visite d'évaluation ; décision sous 2 mois."]] }
  ],
  accompagnement: "Notre équipe vous accompagne dans ces démarches : attestation de loyer pour la Caf, attestation fiscale annuelle.",
  avert: "Informations générales à jour au 27 novembre 2026, données à titre indicatif et sous réserve d'évolution de la réglementation. L'éligibilité et le montant de chaque aide sont déterminés par l'organisme qui la verse, au vu de votre situation personnelle. Fiches officielles : service-public.gouv.fr F1280 (ALS), F12 (crédit d'impôt), F249 (APA)."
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
    const taille = abat ? 8.7 : 9.3;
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
    texte(e.libelle, G, y, 10, normal, gris);
    aDroite(e.valeur, D, y, 10, normal, gris);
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
  // Renvois fournis par l'application (absents en court séjour) ; l'ancien format garde le (**) d'origine.
  const renvoi2 = d.version === 4 ? d.renvoi2 : RENVOI_APA;
  for (const r of [d.renvoi1, renvoi2].filter(Boolean)) {
    paragraphe(r, G, L, 7.9, italique, pale, 10.2);
    y -= 5;
  }
  y -= 6;
  place(28);
  texte(d.texteValidite, G, y, 9, italique);
  y -= 13;
  texte("Tarifs sous réserve de la disponibilité de la chambre à la date de réservation définitive.",
    G, y, 9, grasItal);

  /* ---------------------------------------------------------- verso */
  // Pas de page des aides pour un court séjour : l'ALS exige une résidence principale
  // et le crédit d'impôt n'est pas simulé. L'ancien format (sans indicateur) est un séjour permanent.
  // L'application peut aussi demander de ne pas la joindre (case décochée).
  const avecVerso = d.verso !== undefined ? Boolean(d.verso) : d.creditInclus !== false;
  if (avecVerso) {
    nouvellePage();
    const lavande = rgb(0.937, 0.929, 0.988), doux = rgb(0.3, 0.3, 0.33);

    // Logo en haut à gauche, puis bandeau de titre à sa droite
    page.drawImage(logo, { x: G, y: y - 52, width: 62, height: 62 });
    const xB = G + 76;
    page.drawRectangle({ x: xB, y: y - 52, width: D - xB, height: 62, color: lavande });
    page.drawRectangle({ x: xB, y: y - 52, width: 4, height: 62, color: indigo });
    texte(VERSO.titre, xB + 18, y - 16, 20, gras, indigo);
    texte(VERSO.sousTitre, xB + 18, y - 36, 11, normal, doux);
    y -= 74;
    paragraphe(VERSO.chapeau, G, L, 9.6, normal, doux, 12.5);
    y -= 10;

    // Icônes simples dans un rond lavande
    const rond = (cx, cy) => page.drawCircle({ x: cx, y: cy, size: 22, color: lavande });
    const icones = {
      ci: (cx, cy) => { rond(cx, cy); const t = "50 %"; texte(t, cx - gras.widthOfTextAtSize(t, 12) / 2, cy - 4.3, 12, gras, indigo); },
      maison: (cx, cy) => { rond(cx, cy);
        page.drawSvgPath("M -11 -1 L 0 -11 L 11 -1 M -8 -3 L -8 10 L 8 10 L 8 -3 M -3 10 L -3 3 L 3 3 L 3 10",
          { x: cx, y: cy, borderColor: indigo, borderWidth: 1.6 }); },
      coeur: (cx, cy) => { rond(cx, cy);
        page.drawSvgPath("M 0 9 C -2 7 -11 2 -11 -4 C -11 -8 -8 -10 -5.5 -10 C -3 -10 -1 -8.5 0 -6.5 C 1 -8.5 3 -10 5.5 -10 C 8 -10 11 -8 11 -4 C 11 2 2 7 0 9 Z",
          { x: cx, y: cy, borderColor: indigo, borderWidth: 1.6 }); }
    };

    // Une ligne étiquetée : intitulé en gras, texte à la suite, retour à la ligne sous le texte.
    const TS = 9.4, IL = 12, xT = G + 66, wT = D - xT - 12;
    const decoupeLigne = (etiq, corps) => {
      const we = gras.widthOfTextAtSize(sur(etiq) + " ", TS);
      const premiers = decoupe(corps, normal, TS, wT - we);
      const reste = premiers.length > 1 ? decoupe(premiers.slice(1).join(" "), normal, TS, wT) : [];
      return { we, lignes: [premiers[0] || "", ...reste] };
    };

    for (const a of VERSO.aides) {
      const blocs = a.lignes.map(([e, c]) => [e, decoupeLigne(e, c)]);
      const nl = blocs.reduce((s, [, b]) => s + b.lignes.length, 0);
      const h = 46 + nl * IL + (blocs.length - 1) * 4 + 12;
      place(h + 12);
      page.drawRectangle({ x: G, y: y - h, width: L, height: h, borderColor: trait, borderWidth: 0.8 });
      icones[a.icone](G + 33, y - 38);
      let yy = y - 22;
      texte(a.titre, xT, yy, 13.5, gras); yy -= 15;
      texte(a.sous, xT, yy, 9, italique, pale); yy -= 17;
      for (const [e, b] of blocs) {
        texte(e, xT, yy, TS, gras, indigo);
        b.lignes.forEach((l, i) => texte(l, i ? xT : xT + b.we, yy - i * IL, TS, normal, doux));
        yy -= b.lignes.length * IL + 4;
      }
      y -= h + 12;
    }

    y -= 4;
    place(40);
    texte(VERSO.accompagnement, G, y, ajuste(VERSO.accompagnement, gras, 9.4, 7.5, L), gras);
    y -= 16;
    paragraphe(VERSO.avert, G, L, 7.3, italique, pale, 9.2);
  }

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

/* ------------------------------------------------- e-mail par Microsoft 365 */
// Le PDF est envoyé à la personne choisie dans « Émis par », depuis la boîte
// M365_EXPEDITEUR, par l'API Microsoft Graph (application Azure, permission Mail.Send).
// Sans les quatre variables M365_*, l'envoi est simplement ignoré.
const M365 = () => ({
  tenant: process.env.M365_TENANT_ID, client: process.env.M365_CLIENT_ID,
  secret: process.env.M365_CLIENT_SECRET, expediteur: process.env.M365_EXPEDITEUR
});
const m365Configure = () => Object.values(M365()).every(Boolean);

async function adresseNotion(idUtilisateur) {
  const r = await fetch(NOTION + "/users/" + idUtilisateur, {
    headers: { authorization: "Bearer " + process.env.NOTION_TOKEN, "Notion-Version": VERSION }
  });
  const u = await r.json();
  if (!r.ok) throw new Error(u.message || "Notion " + r.status);
  return { nom: u.name || "", email: (u.person && u.person.email) || null };
}

async function jetonGraph() {
  const c = M365();
  const r = await fetch(`https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.client, client_secret: c.secret,
      scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" })
  });
  const t = await r.json();
  if (!r.ok) throw new Error("Microsoft 365 : " + (t.error_description || t.error || r.status));
  return t.access_token;
}

const echappe = t => String(t || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function envoieParEmail(d, destinataire, octets, nomFichier, urlNotion) {
  const recap = (d.recap || []).filter(([k]) => /Maison|Chambre|Séjour|Reste à charge|Total du séjour|Numéro/.test(k));
  const html = `<p>Bonjour ${echappe((destinataire.nom || "").split(" ")[0])},</p>
<p>Voici le devis que vous venez de valider pour <b>${echappe((d.destinataire || []).join(", "))}</b>, en pièce jointe. Il est enregistré dans Notion au statut « Créé ».</p>
<ul>${recap.map(([k, v]) => `<li><b>${echappe(k)} :</b> ${echappe(v)}</li>`).join("")}</ul>
<p><a href="${echappe(urlNotion)}">Ouvrir la ligne dans Notion</a></p>
<p style="color:#777;font-size:12px">Message automatique de L'Application Chez Jeannette.</p>`;
  const jeton = await jetonGraph();
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(M365().expediteur)}/sendMail`, {
    method: "POST",
    headers: { authorization: "Bearer " + jeton, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        subject: `Devis ${d.numero} - ${d.titre}`,
        body: { contentType: "HTML", content: html },
        toRecipients: [{ emailAddress: { address: destinataire.email } }],
        attachments: [{ "@odata.type": "#microsoft.graph.fileAttachment", name: nomFichier,
          contentType: "application/pdf", contentBytes: Buffer.from(octets).toString("base64") }]
      },
      saveToSentItems: true
    })
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error("Microsoft 365 : " + ((e.error && e.error.message) || r.status));
  }
}

/* ------------------------------------------------- colonnes de la base DEVIS */
const euros = (n) => ({ number: Number.isFinite(Number(n)) && n !== null && n !== "" ? Math.round(Number(n) * 100) / 100 : null });
const jour = (iso) => ({ date: iso ? { start: String(iso).slice(0, 10) } : null });
const niveauNotion = (n) => (n ? { select: { name: "AIDE " + n } } : { select: null });
/** Propriétés de la ligne DEVIS : toutes les données du devis en colonnes. */
export function proprietesDevis(d) {
  const c = d.colonnes || {};
  const p = {
    "Nom": { title: [{ text: { content: d.titre } }] },
    "N° devis": { rich_text: [{ text: { content: String(d.numero || "") } }] },
    "Statut": { select: { name: "Créé" } },
    "Date d'émission": jour(d.emission), "Valable jusqu'au": jour(d.validite),
    "Maison": { relation: d.chambre && d.chambre.maisonPage ? [{ id: d.chambre.maisonPage }] : [] },
    "Niveau d'aide": niveauNotion(c.niveau1 || d.niveau),
    "Montant saisi à la main": { checkbox: Boolean(d.forces) },
  };
  if (c.chambreId) p["Chambre"] = { relation: [{ id: c.chambreId }] };
  if (c.chambre2Id) p["Chambre 2"] = { relation: [{ id: c.chambre2Id }] };
  if (c.configuration) p["Configuration"] = { select: { name: c.configuration } };
  if (c.typeSejour) p["Type de séjour"] = { select: { name: c.typeSejour } };
  if (c.entree) p["Entrée"] = jour(c.entree);
  if (c.sortie) p["Sortie"] = jour(c.sortie);
  if (c.niveau2) p["Niveau d'aide personne 2"] = niveauNotion(c.niveau2);
  for (const [col, cle] of [["Loyer", "loyer"], ["Parahôtelier", "para"], ["Charges", "charges"], ["Forfait services", "forfait"], ["Courses", "courses"],
    ["Total brut", "brut"], ["Crédit d'impôt", "credit"], ["Reste à charge", "rac"], ["Frais de coordination", "frais"], ["Dépôt de garantie", "dg"]]) {
    if (c[cle] !== undefined) p[col] = euros(c[cle]);
  }
  if (c.offre) p["Offre d'ouverture"] = { rich_text: [{ text: { content: String(c.offre).slice(0, 1900) } }] };
  return p;
}

/* -------------------------------------------------------------- la route */

export default async (req) => {
  const acces = await autorise(req, "devis");
  if (!acces.ok) return acces.reponse;
  let brut;
  try { brut = await req.json(); }
  catch { return Response.json({ erreur: "Corps illisible" }, { status: 400 }); }

  if (!brut || !brut.titre || !Array.isArray(brut.lignes) || !brut.chambre || !brut.chambre.maisonPage) {
    return Response.json({ erreur: "Simulation incomplète" }, { status: 400 });
  }
  const d = normalise(brut);

  // 1. Le PDF. Un échec ici ne doit jamais faire perdre la ligne.
  // Le même PDF est joint à Notion et renvoyé à l'application, qui le télécharge :
  // le document remis à la famille est toujours celui qui est enregistré.
  let idFichier = null, nomFichier = null, soucisPdf = null, octets = null;
  try {
    nomFichier = nomDeFichier(d.titre, d.chambre.ident, d.numero);
    octets = await fabriquePdf(d);
    idFichier = await deposeFichier(octets, nomFichier);
  } catch (e) { soucisPdf = e.message; }

  // 2. La ligne.
  const proprietes = proprietesDevis(d);
  if (d.commercialId) proprietes["Émis par"] = { people: [{ id: d.commercialId }] };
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
    // 3. L'e-mail avec le PDF : à la personne connectée (qui a validé le devis) et, si c'est quelqu'un d'autre,
    // à la personne « Émis par ». Un échec ici ne bloque ni la ligne ni le PDF.
    let email = null, qui = { nom: "", email: null };
    if (d.commercialId) { try { qui = await adresseNotion(d.commercialId); } catch (e) { qui = { nom: "", email: null }; } }
    const ca = configAuth();
    const moi = ca.active ? await lisSession(req, ca).catch(() => null) : null;
    const pour = [];
    if (moi && moi.email) pour.push({ nom: moi.nom || "", email: moi.email });
    if (qui.email && !pour.some((x) => x.email.toLowerCase() === qui.email.toLowerCase())) pour.push(qui);
    if (!octets) email = { envoye: false, motif: "pas de PDF à envoyer" };
    else if (!m365Configure()) email = { envoye: false, motif: "envoi par e-mail pas encore configuré" };
    else if (!pour.length) email = { envoye: false, motif: d.commercialId ? "adresse e-mail introuvable dans Notion pour " + (qui.nom || "cette personne") : "aucune adresse : personne connectée inconnue et « Émis par » vide" };
    else {
      const envoyes = [], ratés = [];
      for (const x of pour) {
        try { await envoieParEmail(d, x, octets, nomFichier, p.url); envoyes.push(x.email); }
        catch (e) { ratés.push(x.email + " (" + e.message + ")"); }
      }
      email = envoyes.length ? { envoye: true, a: envoyes.join(" et "), ...(ratés.length ? { motif: "non envoyé à " + ratés.join(", ") } : {}) } : { envoye: false, motif: ratés.join(", ") };
    }
    // 4. L'e-mail d'information CODIR (L'Application). S'ajoute à l'envoi ci-dessus ;
    // ne lève jamais d'erreur et ne bloque ni la ligne ni le PDF.
    const notifCodir = await envoieNotification(
      saisieDepuisDevis(d, qui, p.url, { pdfOk: Boolean(idFichier), email }),
      { piecesJointes: octets ? [{ name: nomFichier, contentType: "application/pdf", contentBytes: Buffer.from(octets).toString("base64") }] : [] });
    return Response.json({
      url: p.url, id: p.id, fichier: nomFichier, pdf: Boolean(idFichier), email, notifCodir,
      pdfBase64: octets ? Buffer.from(octets).toString("base64") : null,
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
