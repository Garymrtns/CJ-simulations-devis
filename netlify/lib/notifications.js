// @ts-check
/**
 * Notifications CODIR de L'Application - Chez Jeannette.
 *
 * À chaque saisie validée dans l'application (devis, prospect, arrivée,
 * transfert, séjour, départ, annulation), un e-mail récapitulatif part vers
 * les membres du CODIR concernés, depuis la boîte admin@chezjeannette.fr.
 *
 * Ces e-mails d'information s'AJOUTENT aux envois existants (le devis PDF
 * envoyé à la personne « Émis par » reste inchangé, voir devis.js).
 *
 * Règles (docs/NOTIFICATIONS.md) :
 * - un e-mail par saisie validée, jamais un par champ ; un couple = un seul e-mail ;
 * - envoyé APRÈS l'écriture du journal SAISIES COMMERCIALES ;
 * - un échec d'envoi ne bloque jamais la saisie : il est renvoyé à l'appelant,
 *   qui l'inscrit dans le journal ;
 * - « Répondre » écrit à la personne qui a fait la saisie ;
 * - aucune date de naissance ni coordonnée personnelle dans l'e-mail.
 *
 * Variables d'environnement (Netlify) :
 * - M365_TENANT_ID, M365_CLIENT_ID, M365_CLIENT_SECRET : application Azure déjà
 *   utilisée par le simulateur (permission Graph Mail.Send) ;
 * - NOTIF_EXPEDITEUR : boîte d'envoi, par défaut admin@chezjeannette.fr ;
 * - NOTIF_DESTINATAIRES : adresses séparées par des virgules, par défaut
 *   gary@, alexandre@ et josephine@chezjeannette.fr ;
 * - NOTIF_ACTIVE : "non" coupe tous les envois (tests, maintenance).
 */

import { LOGO_EMAIL_PNG } from "./logo-email.js";

export const DESTINATAIRES_PAR_DEFAUT = [
  "gary@chezjeannette.fr",
  "alexandre@chezjeannette.fr",
  "josephine@chezjeannette.fr",
];
export const EXPEDITEUR_PAR_DEFAUT = "admin@chezjeannette.fr";

/** Couleurs de la charte 2026. */
const C = {
  violet: "#3C33C3", fonce: "#2B2E71", texte2: "#46437F", discret: "#5B5799",
  clair: "#EBEBFA", bordure: "#DCDAF0", corail: "#FF8859",
  alerteTexte: "#8A2E12", alerteFond: "#FBE8E1", modifTexte: "#7A2E0E", modifFond: "#FFEDE4",
};

/**
 * Types de saisie. libelle = pastille et début d'objet ; teinte = couleur de la pastille.
 * @type {Record<string, {libelle: string, teinte: string}>}
 */
export const TYPES = {
  devis_cree:        { libelle: "Devis créé",                teinte: C.violet },
  prospect_cree:     { libelle: "Nouveau prospect chaud",    teinte: C.violet },
  prospect_modifie:  { libelle: "Prospect chaud modifié",    teinte: C.violet },
  arrivee_creee:     { libelle: "Nouvelle arrivée",          teinte: C.violet },
  arrivee_modifiee:  { libelle: "Arrivée prévue modifiée",   teinte: C.violet },
  transfert:         { libelle: "Transfert de chambre",      teinte: C.fonce },
  sejour_modifie:    { libelle: "Séjour modifié",            teinte: C.fonce },
  depart:            { libelle: "Départ",                    teinte: C.fonce },
  annulation:        { libelle: "Arrivée annulée",           teinte: C.alerteTexte },
  saisie_incomplete: { libelle: "Saisie incomplète",         teinte: C.alerteTexte },
  connexion:         { libelle: "Nouvelle connexion",        teinte: C.fonce },
  retour:            { libelle: "Retour sur L'Application",  teinte: C.violet },
};

/**
 * @typedef {Object} Lien
 * @property {string} libelle  ex. « Fiche senior »
 * @property {string} url      lien Notion
 *
 * @typedef {Object} Ligne
 * @property {string} champ
 * @property {string} [valeur]  pour une création
 * @property {string} [avant]   pour une modification
 * @property {string} [apres]   pour une modification
 *
 * @typedef {Object} Saisie
 * @property {keyof typeof TYPES} type
 * @property {string} titre          phrase d'une ligne, ex. « MARTIN Jeanne entre à Choisy-le-Roi, chambre 1 »
 * @property {string[]} objet        morceaux de l'objet après le libellé, ex. ["MARTIN Jeanne", "Choisy-le-Roi, ch. 1", "04/01/2027"]
 * @property {{nom: string, email?: string}} auteur
 * @property {string} quand          ISO 8601
 * @property {Ligne[]} lignes
 * @property {string[]} [aSavoir]    points d'attention (court séjour sans date de fin, conjoint concerné…)
 * @property {Lien[]} [liens]
 * @property {string} [numeroSaisie] N° du journal SAISIES COMMERCIALES
 * @property {string} [pied]         texte du pied de page (défaut : information CODIR)
 */

const echappe = (/** @type {unknown} */ t) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] || c);

/** Champs interdits dans un e-mail (protection des données). */
const CHAMPS_INTERDITS = /naissance|t[ée]l[ée]phone|e-?mail|adresse postale|s[ée]curit[ée] sociale/i;

/** Date et heure en français, fuseau de Paris. */
export function dateLongue(iso) {
  const d = new Date(iso);
  const jour = d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const heure = d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
  return `${jour} à ${heure}`;
}

/**
 * Construit l'e-mail (objet, HTML, texte brut) d'une saisie. Pur, sans réseau : testable.
 * @param {Saisie} s
 * @returns {{objet: string, html: string, texte: string}}
 */
export function construisNotification(s) {
  const type = TYPES[s.type];
  if (!type) throw new Error("Type de notification inconnu : " + s.type);
  const lignes = (s.lignes || []).filter((l) => !CHAMPS_INTERDITS.test(l.champ));
  const estModif = lignes.some((l) => l.avant !== undefined || l.apres !== undefined);
  const objet = ["[CJ] " + type.libelle, ...(s.objet || [])].filter(Boolean).join(" · ");
  const quand = dateLongue(s.quand);

  const cellule = `padding:8px 10px;border-bottom:1px solid ${C.bordure};vertical-align:top;font-size:14px;`;
  const tableau = estModif
    ? `<tr><th align="left" style="${cellule}color:${C.discret};font-weight:600">Champ</th><th align="left" style="${cellule}color:${C.discret};font-weight:600">Avant</th><th align="left" style="${cellule}color:${C.discret};font-weight:600">Après</th></tr>` +
      lignes.map((l) => {
        const change = l.avant !== l.apres;
        return `<tr><td style="${cellule}color:${C.texte2}">${echappe(l.champ)}</td>` +
          `<td style="${cellule}color:${C.texte2}">${echappe(l.avant ?? "—")}</td>` +
          `<td style="${cellule}${change ? `color:${C.modifTexte};background:${C.modifFond};font-weight:600` : `color:${C.fonce}`}">${echappe(l.apres ?? "—")}</td></tr>`;
      }).join("")
    : lignes.map((l) => `<tr><td style="${cellule}color:${C.texte2};width:42%">${echappe(l.champ)}</td><td style="${cellule}color:${C.fonce};font-weight:600">${echappe(l.valeur ?? "—")}</td></tr>`).join("");

  const aSavoir = (s.aSavoir || []).length
    ? `<div style="margin:18px 0 0;padding:12px 14px;border-radius:10px;background:${s.type === "saisie_incomplete" ? C.alerteFond : C.modifFond};color:${s.type === "saisie_incomplete" ? C.alerteTexte : C.modifTexte};font-size:14px;line-height:1.5"><b>À savoir</b><ul style="margin:6px 0 0;padding-left:18px">${(s.aSavoir || []).map((t) => `<li>${echappe(t)}</li>`).join("")}</ul></div>`
    : "";

  const liens = (s.liens || []).length
    ? `<p style="margin:20px 0 0">${(s.liens || []).map((l) => `<a href="${echappe(l.url)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:999px;border:1px solid ${C.violet};color:${C.violet};text-decoration:none;font-size:14px;font-weight:600">${echappe(l.libelle)}</a>`).join("")}</p>`
    : "";

  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:0;background:${C.clair}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.clair};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden;font-family:Poppins,Arial,Helvetica,sans-serif;color:${C.fonce}">
<tr><td style="padding:18px 24px;border-bottom:3px solid ${C.corail}"><table role="presentation" width="100%"><tr>
<td><img src="cid:logo-cj" width="88" alt="Chez Jeannette" style="display:block;border:0"></td>
<td align="right" style="font-size:13px;color:${C.discret}">L’Application<br>${s.type === "connexion" ? "Sécurité" : "Information"}</td></tr></table></td></tr>
<tr><td style="padding:24px">
<span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${type.teinte};color:#FFFFFF;font-size:12px;font-weight:600;letter-spacing:.03em">${echappe(type.libelle)}</span>
<h1 style="margin:12px 0 6px;font-size:20px;line-height:1.35;color:${C.fonce}">${echappe(s.titre)}</h1>
<p style="margin:0;font-size:13px;color:${C.discret}">Saisi par <b>${echappe(s.auteur.nom)}</b>, le ${echappe(quand)}${s.numeroSaisie ? ` · journal n° ${echappe(s.numeroSaisie)}` : ""}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;border-collapse:collapse;border-top:1px solid ${C.bordure}">${tableau}</table>
${aSavoir}${liens}
</td></tr>
<tr><td style="padding:16px 24px;background:${C.clair};font-size:12px;line-height:1.5;color:${C.discret}">${echappe(s.pied || `Message d’information automatique envoyé à chaque saisie dans L’Application aux personnes désignées par l’administrateur. « Répondre » écrit à ${s.auteur.nom}. Pour corriger, passez par L’Application ou par Notion.`)}</td></tr>
</table></td></tr></table></body></html>`;

  const texte = [
    type.libelle.toUpperCase(),
    s.titre,
    `Saisi par ${s.auteur.nom}, le ${quand}${s.numeroSaisie ? ` (journal n° ${s.numeroSaisie})` : ""}`,
    "",
    ...lignes.map((l) => estModif ? `- ${l.champ} : ${l.avant ?? "—"} -> ${l.apres ?? "—"}` : `- ${l.champ} : ${l.valeur ?? "—"}`),
    ...((s.aSavoir || []).length ? ["", "À savoir :", ...(s.aSavoir || []).map((t) => "- " + t)] : []),
    ...((s.liens || []).length ? ["", ...(s.liens || []).map((l) => `${l.libelle} : ${l.url}`)] : []),
  ].join("\n");

  return { objet, html, texte };
}

/** Configuration lue dans l'environnement. */
export function configNotifications(env = process.env) {
  const destinataires = (env.NOTIF_DESTINATAIRES || DESTINATAIRES_PAR_DEFAUT.join(","))
    .split(",").map((a) => a.trim()).filter(Boolean);
  return {
    active: (env.NOTIF_ACTIVE || "oui").toLowerCase() !== "non",
    expediteur: env.NOTIF_EXPEDITEUR || EXPEDITEUR_PAR_DEFAUT,
    destinataires,
    tenant: env.M365_TENANT_ID, client: env.M365_CLIENT_ID, secret: env.M365_CLIENT_SECRET,
  };
}

/**
 * Envoie la notification. Ne lève jamais d'erreur : renvoie {envoye, motif?}
 * pour que l'appelant l'inscrive dans le journal SAISIES COMMERCIALES.
 * @param {Saisie} s
 * @param {{env?: Record<string,string|undefined>, fetchImpl?: typeof fetch, destinataires?: string[]}} [options]
 */
export async function envoieNotification(s, options = {}) {
  const c = configNotifications(options.env || process.env);
  if (options.destinataires) c.destinataires = options.destinataires;
  else if (!options.env) {
    // Liste réglée par l'administrateur dans L'Application, si elle existe.
    try {
      const { reglages } = await import("./acces.js");
      const r = await reglages();
      if (Array.isArray(r.destinatairesInfo) && r.destinatairesInfo.length) c.destinataires = r.destinatairesInfo;
    } catch { /* registre indisponible : valeur par défaut */ }
  }
  const f = options.fetchImpl || fetch;
  if (!c.active) return { envoye: false, motif: "notifications coupées (NOTIF_ACTIVE=non)" };
  if (!c.tenant || !c.client || !c.secret) return { envoye: false, motif: "Microsoft 365 pas configuré" };
  if (!c.destinataires.length) return { envoye: false, motif: "aucun destinataire" };
  try {
    const { objet, html } = construisNotification(s);
    const t = await f(`https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: c.client, client_secret: c.secret,
        scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
    });
    const jeton = await t.json();
    if (!t.ok) return { envoye: false, motif: "Microsoft 365 : " + (jeton.error_description || jeton.error || t.status) };
    const message = {
      subject: objet,
      body: { contentType: "HTML", content: html },
      toRecipients: c.destinataires.map((address) => ({ emailAddress: { address } })),
      attachments: [{ "@odata.type": "#microsoft.graph.fileAttachment", name: "logo-cj.png",
        contentType: "image/png", contentId: "logo-cj", isInline: true, contentBytes: LOGO_EMAIL_PNG }],
    };
    if (s.auteur.email) message.replyTo = [{ emailAddress: { address: s.auteur.email, name: s.auteur.nom } }];
    // Pièces jointes (ex. PDF du devis). Graph limite un envoi direct à environ 3 Mo de pièces jointes.
    for (const pj of options.piecesJointes || []) {
      if (pj && pj.contentBytes && pj.contentBytes.length < 3.5 * 1024 * 1024) message.attachments.push({ "@odata.type": "#microsoft.graph.fileAttachment", name: pj.name, contentType: pj.contentType || "application/pdf", contentBytes: pj.contentBytes });
    }
    const r = await f(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(c.expediteur)}/sendMail`, {
      method: "POST",
      headers: { authorization: "Bearer " + jeton.access_token, "content-type": "application/json" },
      body: JSON.stringify({ message, saveToSentItems: true }),
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      return { envoye: false, motif: "Microsoft 365 : " + ((e.error && e.error.message) || r.status) };
    }
    return { envoye: true, a: c.destinataires };
  } catch (e) {
    return { envoye: false, motif: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Propriétés à écrire sur la ligne du journal SAISIES COMMERCIALES après l'envoi
 * (colonnes créées le 29/12/2026, validées par Gary).
 * @param {{envoye: boolean, motif?: string}} resultat retour de envoieNotification
 */
export function proprietesJournal(resultat) {
  return {
    "Notification CODIR envoyée": { checkbox: !!resultat.envoye },
    "Motif notification": {
      rich_text: resultat.envoye || !resultat.motif ? [] : [{ type: "text", text: { content: String(resultat.motif).slice(0, 1900) } }],
    },
  };
}
