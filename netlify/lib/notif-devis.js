// @ts-check
/**
 * Transforme un devis validé (format version 4 envoyé par l'écran) en saisie
 * pour la notification CODIR. Aucune donnée nouvelle : tout vient du récapitulatif
 * que le devis écrit déjà dans Notion.
 */

/** Lignes du récapitulatif reprises dans l'e-mail CODIR, dans cet ordre. */
const CHAMPS = ["Numéro", "Maison", "Chambre", "Chambres", "Configuration", "Séjour", "Niveau d'aide",
  "Total brut", "Reste à charge", "Total du séjour", "Par personne", "Offre d'ouverture", "Frais de coordination", "Dépôt de garantie"];

/**
 * @param {any} d devis normalisé
 * @param {{nom: string, email?: string|null}} auteur personne « Émis par »
 * @param {string} urlNotion lien de la ligne DEVIS / SIMULATIONS
 * @param {{pdfOk: boolean, email: any}} suites résultat du PDF et de l'e-mail à l'émettrice
 * @returns {import("./notifications.js").Saisie}
 */
export function saisieDepuisDevis(d, auteur, urlNotion, suites) {
  const recap = new Map((d.recap || []).map(([k, v]) => [String(k), String(v)]));
  const montant = recap.get("Reste à charge") || recap.get("Total du séjour") || "";
  const lieu = [recap.get("Maison"), d.chambre && d.chambre.label].filter(Boolean).join(", ");
  const aSavoir = [];
  if (d.forces) aSavoir.push("Montant saisi à la main sur ce devis (crédit d'impôt, frais ou dépôt) : à vérifier dans Notion.");
  if (!suites.pdfOk) aSavoir.push("Ligne créée dans Notion, mais le PDF n'a pas pu être joint.");
  if (suites.pdfOk) aSavoir.push("Le PDF du devis est joint à cet e-mail.");
  if (suites.email && suites.email.envoye) aSavoir.push(`PDF également envoyé à ${suites.email.a}.`);
  if (suites.email && suites.email.motif) aSavoir.push("PDF non envoyé par e-mail : " + suites.email.motif + ".");
  return {
    type: "devis_cree",
    titre: `Devis pour ${d.titre}${lieu ? ", " + lieu : ""}`,
    objet: [d.titre, lieu, montant.replace(" /mois", "/mois")].filter(Boolean),
    auteur: { nom: auteur.nom || "Émetteur non renseigné", email: auteur.email || undefined },
    quand: new Date().toISOString(),
    lignes: CHAMPS.filter((k) => recap.has(k)).map((k) => ({ champ: k, valeur: recap.get(k) })),
    aSavoir,
    liens: urlNotion ? [{ libelle: "Ligne DEVIS / SIMULATIONS", url: urlNotion }] : [],
  };
}
