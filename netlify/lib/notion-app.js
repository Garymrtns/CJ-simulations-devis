// @ts-check
/**
 * Accès Notion des modules de L'Application (hors Devis, qui garde son propre code repris
 * de la production). Règles de docs/compatibilite (claude/compatibilite-notion-application.md) :
 * - jamais d'archivage ni de suppression ;
 * - relations lues par l'endpoint de propriété, jamais depuis la fiche (tronquées au-delà de 25) ;
 * - aucune valeur de liste écrite si elle n'existe pas déjà dans le schéma (l'API la créerait) ;
 * - relance automatique sur 429 et erreurs 5xx.
 */

const NOTION = "https://api.notion.com/v1";
const VERSION = "2025-09-03";

/** Bases (data sources) de production. */
// Chaque identifiant peut être remplacé par une variable NOTION_DS_<BASE> (tests au bac à sable).
const ds = (cle, defaut) => process.env["NOTION_DS_" + cle] || defaut;
export const DS = {
  SENIORS: ds("SENIORS", "31a70343-bf38-80aa-9ea6-000b28ec7e8c"),
  OCCUPATIONS: ds("OCCUPATIONS", "31a70343-bf38-8069-98cb-000b8918f2db"),
  CHAMBRES: ds("CHAMBRES", "31a70343-bf38-80a4-b544-000b590d9dab"),
  PROSPECTS: ds("PROSPECTS", "42b70343-bf38-8193-855f-000b4b84314d"),
  SAISIES: ds("SAISIES", "42b70343-bf38-815e-9ff1-000be4855ddb"),
  DEVIS: ds("DEVIS", "44570343-bf38-81ee-89ad-000bc4dce927"), // base DEVIS de L'Application (29/12/2026)
  MAISONS: ds("MAISONS", "1fc70343-bf38-80c7-9835-000b6257ed39"),
  // Absences et remises : pas d'identifiant par défaut tant que les bases de production n'existent pas.
  ABSENCES: ds("ABSENCES", ""),
  AJUSTEMENTS: ds("AJUSTEMENTS", ""),
  // Ancienne base DEVIS / SIMULATIONS : lue seulement (recherche « anciens devis »). "aucune" la désactive.
  DEVIS_ANCIEN: ds("DEVIS_ANCIEN", "2ae70343-bf38-802d-9627-000b5df4e3eb"),
};

/** Noms affichés des bases, pour les messages d'erreur. */
export const NOMS_BASES = { SENIORS: "SENIORS", OCCUPATIONS: "OCCUPATIONS", CHAMBRES: "CHAMBRES", PROSPECTS: "PROSPECTS CHAUDS", SAISIES: "SAISIES COMMERCIALES", DEVIS: "DEVIS", MAISONS: "MAISONS PARTAGEES", ABSENCES: "ABSENCES", AJUSTEMENTS: "AJUSTEMENTS", DEVIS_ANCIEN: "DEVIS / SIMULATIONS" };

/** Colonnes écrites par l'application, contrôlées au démarrage de chaque saisie. */
export const COLONNES = {
  SENIORS: ["NOM Prénom", "Genre", "Date Naiss.", "Niveau AIDE", "Conjoint"],
  OCCUPATIONS: ["N° OCC", "SENIORS", "CHAMBRES", "Couple", "Type Séjour", "Date Entrée", "Date Sortie", "Fin immersion / Temp.", "Motif de sortie", "Raisons de sortie", "Devis (application)"],
  PROSPECTS: ["Prospect", "NOM", "Prénom(s)", "Type", "Chambres visées", "Confiance", "Statut", "Déjà suivi", "Commentaire", "Conjoint", "Type de séjour envisagé", "Durée", "Délai annoncé", "Arrivée au plus tard", "Sortie estimée", "Devis", "Prospect existant"],
  SAISIES: ["Saisie", "Statut saisie", "Message contrôle", "Notification CODIR envoyée", "Motif notification", "Seniors créés ou reliés", "Occupations créées", "Occupations modifiées", "Fiches prospect", "Date d'effet", "Raisons"],
  DEVIS: ["Nom", "Statut", "Occupation", "Chambre", "Niveau d'aide", "Prospect"],
  ABSENCES: ["Absence", "OCCUPATION", "SENIORS", "Motif", "Dernier jour présent", "Jour de retour", "Statut", "Commentaire", "Saisi par"],
  AJUSTEMENTS: ["Ajustement", "Mois facturé", "Maison", "Statut", "Régime", "OCCUPATION", "SENIORS", "ABSENCES", "Jours déduits courses", "Jours déduits services", "Courses calculées", "Services calculés", "Remise courses", "Remise services", "Détail du calcul", "Détail technique", "Commentaire", "Validé par", "Validé le", "Saisi dans XIMI le"],
};

let jeton = () => process.env.NOTION_APP_TOKEN || process.env.NOTION_TOKEN || "";
/** Pour les tests : remplace le client HTTP. */
let client = (url, init) => fetch(url, init);
export function _remplaceClient(f) { client = f; }

export async function notion(chemin, corps, methode) {
  for (let essai = 0; ; essai++) {
    const r = await client(NOTION + chemin, {
      method: methode || (corps ? "POST" : "GET"),
      headers: { authorization: "Bearer " + jeton(), "Notion-Version": VERSION, "content-type": "application/json" },
      body: corps ? JSON.stringify(corps) : undefined,
    });
    if ((r.status === 429 || r.status >= 500) && essai < 3) {
      await new Promise((ok) => setTimeout(ok, (Number(r.headers.get("retry-after")) || 0.6 * (essai + 1)) * 1000));
      continue;
    }
    if (!r.ok) {
      const texte = await r.text();
      // Base non partagée avec la connexion Notion : message clair, avec le nom de la base.
      if (r.status === 404 && /object_not_found/.test(texte)) {
        const id = (texte.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/) || [])[0];
        const base = Object.keys(DS).find((k) => DS[k] === id);
        throw new Error(`L'Application n'a pas accès à la base Notion ${base ? "« " + NOMS_BASES[base] + " »" : id || ""} : la connexion Notion doit y être ajoutée (prévenez l'administrateur).`);
      }
      throw new Error("Notion " + r.status + " " + texte.slice(0, 300));
    }
    return r.json();
  }
}

/* --------------------------------------------------------------- schéma */
const caches = new Map();
export async function schema(base) {
  const c = caches.get(base);
  if (c && Date.now() - c.t < 10 * 60 * 1000) return c.s;
  const s = (await notion(`/data_sources/${DS[base]}`)).properties;
  caches.set(base, { t: Date.now(), s });
  return s;
}
/** Vérifie que les colonnes attendues existent ; lève une erreur lisible sinon. */
export async function verifieSchema(bases) {
  const manquantes = [];
  for (const b of bases) {
    const s = await schema(b);
    for (const col of COLONNES[b]) if (!s[col]) manquantes.push(`${b} › ${col}`);
  }
  if (manquantes.length) throw new Error("Notion a changé : colonne(s) introuvable(s) " + manquantes.join(", ") + ". Saisie bloquée, prévenez Gary.");
}
/** Valeur de liste : refusée si l'option n'existe pas (l'API la créerait sans prévenir). */
export async function option(base, colonne, valeur) {
  if (valeur == null || valeur === "") return null;
  const s = await schema(base);
  const p = s[colonne];
  const opts = (p && (p.select || p.status || p.multi_select) || {}).options || [];
  if (!opts.some((o) => o.name === valeur)) { const e = new Error(`Valeur « ${valeur} » absente de ${base} › ${colonne}.`); e.name = "ValeurInconnue"; throw e; }
  return { name: valeur };
}

/* ----------------------------------------------------- écrire des valeurs */
export const P = {
  titre: (t) => ({ title: [{ type: "text", text: { content: String(t || "").slice(0, 1900) } }] }),
  texte: (t) => ({ rich_text: t ? [{ type: "text", text: { content: String(t).slice(0, 1900) } }] : [] }),
  date: (d) => ({ date: d ? { start: d } : null }),
  nombre: (n) => ({ number: n == null ? null : n }),
  case: (b) => ({ checkbox: Boolean(b) }),
  liens: (ids) => ({ relation: (ids || []).filter(Boolean).map((id) => ({ id })) }),
  choix: (o) => ({ select: o }),
};

export const creePage = (base, properties) => notion("/pages", { parent: { type: "data_source_id", data_source_id: DS[base] }, properties });
export const majPage = (id, properties) => notion(`/pages/${id}`, { properties }, "PATCH");

/* -------------------------------------------------------- lire des valeurs */
const textes = (arr) => (arr || []).map((x) => x.plain_text || "").join("");
export function lit(page, colonne) {
  const p = page.properties[colonne];
  if (!p) return null;
  switch (p.type) {
    case "title": return textes(p.title);
    case "rich_text": return textes(p.rich_text);
    case "date": return p.date ? p.date.start.slice(0, 10) : null;
    case "select": return p.select ? p.select.name : null;
    case "status": return p.status ? p.status.name : null;
    case "checkbox": return p.checkbox;
    case "relation": return p.relation.map((r) => r.id);
    case "unique_id": return p.unique_id ? p.unique_id.number : null;
    case "number": return p.number;
    case "formula": return p.formula ? p.formula[p.formula.type] : null;
    default: return null;
  }
}
/** Relation complète, par l'endpoint de propriété (pas de troncature). */
export async function relation(pageId, colonne, page) {
  const idProp = page.properties[colonne].id;
  const ids = [];
  let curseur;
  do {
    const r = await notion(`/pages/${pageId}/properties/${encodeURIComponent(idProp)}` + (curseur ? `?start_cursor=${curseur}` : ""));
    for (const x of r.results || []) if (x.relation) ids.push(x.relation.id);
    curseur = r.has_more ? r.next_cursor : null;
  } while (curseur);
  return ids;
}

/**
 * Requête paginée. « colonnes » (facultatif) limite les propriétés renvoyées : Notion répond bien plus vite,
 * surtout sur OCCUPATIONS (nombreuses formules et rollups). Les noms sont traduits en identifiants via le schéma.
 */
export async function requete(base, filtre, tri, max = 200, colonnes) {
  let suffixe = "";
  if (colonnes && colonnes.length) {
    const s = await schema(base).catch(() => null);
    const ids = s ? colonnes.map((c) => s[c] && s[c].id).filter(Boolean) : [];
    if (ids.length === colonnes.length) suffixe = "?" + ids.map((id) => "filter_properties=" + encodeURIComponent(id)).join("&");
  }
  const lignes = [];
  let curseur;
  do {
    const r = await notion(`/data_sources/${DS[base]}/query${suffixe}`, { filter: filtre, sorts: tri, page_size: 100, start_cursor: curseur });
    lignes.push(...r.results);
    curseur = r.has_more && lignes.length < max ? r.next_cursor : null;
  } while (curseur);
  return lignes;
}
/** Colonnes lues par occupation(), pour les requêtes allégées. */
export const COLONNES_OCC = ["N° OCC", "Date Entrée", "Date Sortie", "Fin immersion / Temp.", "Type Séjour", "Couple", "Raisons de sortie", "CHAMBRES", "SENIORS", "Devis (application)"];

/** Occupation au format des règles (app/regles.js). */
export function occupation(page) {
  return {
    id: page.id, url: page.url, numero: lit(page, "N° OCC"),
    entree: lit(page, "Date Entrée"), sortie: lit(page, "Date Sortie"), fin: lit(page, "Fin immersion / Temp."),
    type: lit(page, "Type Séjour"), couple: lit(page, "Couple"), raisons: lit(page, "Raisons de sortie"),
    chambres: lit(page, "CHAMBRES") || [], seniors: lit(page, "SENIORS") || [], devis: lit(page, "Devis (application)") || [],
  };
}
/** Toutes les occupations d'une chambre (relation CHAMBRES limitée à une chambre par occupation). */
export async function occupationsChambre(chambreId) {
  const pages = await requete("OCCUPATIONS", { property: "CHAMBRES", relation: { contains: chambreId } });
  return pages.map(occupation).filter((o) => o.entree);
}

/** Prochain numéro « OCC-0000 » : le plus grand numéro existant + 1 (numéro provisoire). */
export async function prochainNumeroOcc() {
  const dernieres = await requete("OCCUPATIONS", undefined, [{ property: "ID auto", direction: "descending" }], 20);
  const n = Math.max(0, ...dernieres.map((p) => Number((lit(p, "N° OCC") || "").replace(/\D/g, "")) || 0));
  return "OCC-" + String(n + 1).padStart(4, "0");
}
/**
 * Numéro définitif, identique à l'automatisation Notion d'OCCUPATIONS (relevée le 29/12/2026) :
 * "OCC-" + (ID auto - 14) sur 4 chiffres. OCC_DECALAGE change l'écart ; OCC_NUMEROTATION=max garde le numéro provisoire (bac à sable).
 */
export function numeroOccDepuisId(idAuto) {
  if (process.env.OCC_NUMEROTATION === "max" || !Number.isFinite(idAuto)) return null;
  const decalage = Number(process.env.OCC_DECALAGE ?? 14);
  const n = idAuto - decalage;
  return n > 0 ? "OCC-" + String(n).padStart(4, "0") : null;
}
