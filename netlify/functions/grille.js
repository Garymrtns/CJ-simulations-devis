import { autorise } from "../lib/session.js";
// netlify/functions/grille.js — V4
// Lit les bases CHAMBRES et MAISONS dans Notion et renvoie la grille à l'application.
// Le jeton Notion reste ici, côté serveur. Il n'est jamais envoyé au téléphone.

const NOTION = "https://api.notion.com/v1";
const VERSION = "2025-09-03";

const DS_CHAMBRES = "31a70343-bf38-80a4-b544-000b590d9dab";
const DS_MAISONS  = "1fc70343-bf38-80c7-9835-000b6257ed39";

// Options existantes de la propriété "Chambre" (select) dans DEVIS / SIMULATIONS.
const OPTIONS_CHAMBRE = ["CHAMBRE 1","CHAMBRE 2","CHAMBRE 3","CHAMBRE 4","CHAMBRE 5","CHAMBRE 6",
  "CHAMBRE 7","CHAMBRE 8","CHAMBRE 9","CHAMBRE 10","CHAMBRE 11","chambre 12","T2","STUDIO"];

let cache = null;               // { instant, charge }
const DUREE_CACHE = 10 * 60e3;  // 10 minutes

async function notion(chemin, corps){
  const r = await fetch(NOTION + chemin, {
    method: corps ? "POST" : "GET",
    headers: {
      authorization: "Bearer " + process.env.NOTION_TOKEN,
      "Notion-Version": VERSION,
      "content-type": "application/json"
    },
    body: corps ? JSON.stringify(corps) : undefined
  });
  if(!r.ok) throw new Error("Notion " + r.status + " " + (await r.text()).slice(0, 300));
  return r.json();
}

async function toutesLesLignes(dataSource){
  const lignes = [];
  let curseur;
  do {
    const p = await notion(`/data_sources/${dataSource}/query`,
      curseur ? { start_cursor: curseur, page_size: 100 } : { page_size: 100 });
    lignes.push(...p.results);
    curseur = p.has_more ? p.next_cursor : null;
  } while(curseur);
  return lignes;
}

const nombre = (p, n) => (p[n] && p[n].number != null) ? p[n].number : null;
const texte = (p, n) => {
  const v = p[n];
  if(!v) return "";
  const t = v.rich_text || v.title || [];
  return t.map(x => x.plain_text).join("").trim();
};

// "Chambre 6" -> "Chambre N° 06" ; "Studio" -> "Studio"
function libelle(brut){
  const m = brut.match(/^Chambre (\d+)(.*)$/i);
  return m ? "Chambre N° " + m[1].padStart(2, "0") + m[2] : brut;
}
// "Chambre 6" -> "CHAMBRE 6" si l'option existe dans DEVIS, sinon null
function optionNotion(brut){
  const m = brut.match(/^Chambre (\d+)/i);
  if(m){
    const c = OPTIONS_CHAMBRE.find(o => o.toUpperCase() === ("CHAMBRE " + m[1]));
    return c || null;
  }
  if(/studio/i.test(brut)) return "STUDIO";
  if(/^T2/i.test(brut)) return "T2";
  return null;
}
// Noms affichés sur le devis, par nom Notion sans la mention de bâtiment.
// Une maison absente de la liste garde son nom Notion mis en forme.
const NOMS = {
  "ASNIERES SUR SEINE": "Asnières-sur-Seine",
  "BAGNEUX BRG LA REINE": "Bagneux Bourg-la-Reine",
  "BORDEAUX CAUDERAN": "Bordeaux Caudéran",
  "BORDEAUX FONDAUDEGE": "Bordeaux Fondaudège",
  "CHAVILLE STE MARIE": "Chaville Sainte-Marie",
  "CHOISY LE ROI": "Choisy-le-Roi",
  "COLOMBES FELIX FAURE": "Colombes Félix Faure",
  "GARCHES POINCARE": "Garches Poincaré",
  "JOUY-EN-JOSAS": "Jouy-en-Josas",
  "PARIS 12 - PICPUS": "Paris 12 - Picpus",
  "PARIS 8 - GEORGE V": "Paris 8 - George V",
  "PARIS 9 - MADELEINE": "Paris 9 - Madeleine",
  "VILLENNES / SEINE": "Villennes-sur-Seine"
};
// Les bâtiments A et B d'un même site sont deux pages MAISONS : « MASSY (A) », « MASSY (B) ».
const sansBatiment = brut => brut.replace(/\s*\([AB]\)\s*$/i, "").trim();
// "13 - PARIS 8 - GEORGE V" -> "Paris 8 - George V"
function nomCommercial(brut){
  const base = sansBatiment(brut).replace(/^\d+\s*-\s*/, "");
  if(NOMS[base.toUpperCase()]) return NOMS[base.toUpperCase()];
  return base.toLowerCase().replace(/(^|[\s\-/'])([a-zà-ÿ0-9])/g, (_, a, b) => a + b.toUpperCase());
}
// Seules les maisons ouvertes ou en pré-ouverture sont proposées à la commercialisation.
const STATUTS = ["1. RUN", "2. RAMP-UP", "3. PRE-OUVERTURE"];

// Membres de l'espace, pour la liste « Émis par ». Les robots sont écartés.
async function equipe(){
  const membres = [];
  let curseur;
  do {
    const p = await notion("/users?page_size=100" + (curseur ? "&start_cursor=" + curseur : ""));
    membres.push(...p.results.filter(u => u.type === "person"));
    curseur = p.has_more ? p.next_cursor : null;
  } while(curseur);

  return membres
    .map(u => ({ id: u.id, nom: (u.name || "").trim() || (u.person && u.person.email) || "Sans nom", email: ((u.person && u.person.email) || "").toLowerCase() }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

async function construis(){
  const [chambres, maisons, membres] = await Promise.all([
    toutesLesLignes(DS_CHAMBRES),
    toutesLesLignes(DS_MAISONS),
    equipe().catch(() => [])
  ]);

  const parMaison = new Map();
  for(const m of maisons){
    const nom = texte(m.properties, "Nom");
    const statut = ((m.properties["Statut"] || {}).select || {}).name || "";
    if(!nom || !STATUTS.includes(statut)) continue;
    const bat = (nom.match(/\(([AB])\)\s*$/i) || [])[1];
    parMaison.set(m.id, { page: m.id, nom: nomCommercial(nom), statut,
      batiment: bat ? bat.toUpperCase() : null,
      code: texte(m.properties, "CODE") || sansBatiment(nom) });
  }

  // Un site regroupe ses bâtiments A et B : même CODE, même nom commercial.
  // Chaque chambre garde la page de son propre bâtiment, pour la relation du devis.
  const parc = new Map();
  for(const c of chambres){
    const p = c.properties;
    if(p["Chambre Jeune"] && p["Chambre Jeune"].checkbox) continue;
    const ident = texte(p, "N° Ident.");
    const loyer = nombre(p, "Loyer (TTC)");
    const a1 = nombre(p, "Aide 1 (TTC)");
    // une chambre sans identifiant, sans loyer ou sans forfait n'est pas commercialisable
    if(!ident || loyer == null || a1 == null) continue;

    const rel = (p["🏠 Maisons Partagées"] || {}).relation || [];
    const maison = rel.length ? parMaison.get(rel[0].id) : null;
    if(!maison) continue;

    const cle = maison.code + "|" + maison.nom;
    if(!parc.has(cle)){
      parc.set(cle, { code: cle, nom: maison.nom, statut: maison.statut, chambres: [] });
    }
    const site = parc.get(cle);
    // Statut du site : le plus avancé de ses bâtiments (RUN avant RAMP-UP avant PRE-OUVERTURE).
    if(STATUTS.indexOf(maison.statut) < STATUTS.indexOf(site.statut)) site.statut = maison.statut;
    let brutLabel = texte(p, "N° CH.") || ident;
    // Sur un site à deux bâtiments, le libellé doit dire lequel : « Chambre 4 - B ».
    // Certaines maisons le portent déjà dans Notion, d'autres non (Colombes Félix Faure).
    if(maison.batiment && !new RegExp("-\\s*" + maison.batiment + "\\s*$", "i").test(brutLabel)){
      brutLabel += " - " + maison.batiment;
    }
    site.chambres.push({
      id: c.id,
      ident,
      label: libelle(brutLabel),
      selectNotion: optionNotion(brutLabel),
      maisonPage: maison.page,
      loyer,
      charges: nombre(p, "Charges (TTC)") || 0,
      para: nombre(p, "Parahôt. (TTC)") || 0,
      aides: [a1, nombre(p, "Aide 2 (TTC)"), nombre(p, "Aide 3 (TTC)")],
      courses: nombre(p, "Courses") || 0,
      ci: nombre(p, "Crédit d'Impôt") || 0
    });
  }

  const liste = [...parc.values()]
    .filter(m => m.chambres.length)
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  liste.forEach(m => m.chambres.sort((a, b) => a.ident.localeCompare(b.ident, "fr", { numeric: true })));

  return { extraitLe: new Date().toISOString().slice(0, 10), parc: liste, equipe: membres };
}

export default async (req) => {
  // Grille et équipe : lues par tous les modules, donc ouvertes à toute personne qui a le Devis.
  const acces = await autorise(req, "devis");
  if(!acces.ok) return acces.reponse;
  try{
    if(!cache || Date.now() - cache.instant > DUREE_CACHE){
      cache = { instant: Date.now(), charge: await construis() };
    }
    return Response.json(cache.charge, {
      headers: { "cache-control": "no-store" }
    });
  }catch(e){
    return Response.json({ erreur: e.message }, { status: 502 });
  }
};

export const config = { path: "/api/grille" };
