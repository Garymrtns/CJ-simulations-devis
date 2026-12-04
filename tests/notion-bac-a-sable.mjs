// @ts-check
/**
 * Tests de compatibilité Notion pour L'Application - Chez Jeannette.
 *
 * Tourne UNIQUEMENT sur le bac à sable Notion (page privée
 * « BAC À SABLE · Tests API L'Application »). Le jeton de test ne doit
 * avoir accès qu'à cette page : le premier test le vérifie et arrête tout
 * si une base de production est visible.
 *
 * Lancement : GitHub Actions (workflow notion-bac-a-sable.yml), avec le
 * secret NOTION_TEST_TOKEN. Les résultats sont écrits dans le journal
 * d'exécution ET ajoutés en bas de la page du bac à sable.
 *
 * Node 20+, aucune dépendance.
 */

const TOKEN = process.env.NOTION_TEST_TOKEN;
const API = 'https://api.notion.com/v1';
const VERSION = '2025-09-03';

/** Identifiants du bac à sable (créé le 04/12/2026). */
const BAC = {
  page: '42c70343-bf38-81cb-9850-ea20b9ccf4b6',
  chambres: '42c70343-bf38-8151-b43b-000b28e9cfa7',
  seniors: '42c70343-bf38-8176-8ecd-000b21489f3e',
  occupations: '42c70343-bf38-81c1-b7c2-000b90c8fd8e',
  chambreChois03: '42c70343-bf38-81fe-b5b5-c032a1cccd26',
  seniorJeanne: '42c70343-bf38-8127-8472-e0a5a4055f7b',
  seniorOdette: '42c70343-bf38-8192-873f-fcd11439f308',
};

/** Bases de production : le jeton de test ne doit PAS les voir. */
const PROD = {
  occupations: '31a70343-bf38-8069-98cb-000b8918f2db',
  seniors: '31a70343-bf38-80aa-9ea6-000b28ec7e8c',
  chambres: '31a70343-bf38-80a4-b544-000b590d9dab',
};

/** @type {{test: string, statut: 'OK'|'KO'|'INFO', detail: string}[]} */
const resultats = [];
/** Pages créées pendant le test, mises à la corbeille à la fin. */
const crees = [];

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Appel à l'API Notion. Rejoue une fois après un 429 en respectant Retry-After.
 * @param {string} methode
 * @param {string} chemin
 * @param {object} [corps]
 */
async function notion(methode, chemin, corps) {
  for (let essai = 0; essai < 2; essai++) {
    const rep = await fetch(API + chemin, {
      method: methode,
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        'Notion-Version': VERSION,
        'Content-Type': 'application/json',
      },
      body: corps ? JSON.stringify(corps) : undefined,
    });
    if (rep.status === 429 && essai === 0) {
      const attente = Number(rep.headers.get('retry-after') || 1) * 1000;
      await pause(attente);
      continue;
    }
    const json = await rep.json().catch(() => ({}));
    return { status: rep.status, json };
  }
  throw new Error('inatteignable');
}

/** @param {string} test @param {'OK'|'KO'|'INFO'} statut @param {string} detail */
function noter(test, statut, detail) {
  resultats.push({ test, statut, detail });
  console.log(`[${statut}] ${test} : ${detail}`);
}

async function creerOccupation(titre, entree, sortie, senior = BAC.seniorOdette) {
  const props = {
    'N° OCC': { title: [{ text: { content: titre } }] },
    SENIORS: { relation: [{ id: senior }] },
    CHAMBRES: { relation: [{ id: BAC.chambreChois03 }] },
    'Date Entrée': { date: { start: entree } },
    'Statut saisie': { select: { name: 'Active' } },
  };
  if (sortie) props['Date Sortie'] = { date: { start: sortie } };
  const r = await notion('POST', '/pages', {
    parent: { type: 'data_source_id', data_source_id: BAC.occupations },
    properties: props,
  });
  if (r.status === 200) crees.push(r.json.id);
  return r;
}

// ---------------------------------------------------------------- tests

async function t0Isolement() {
  for (const [nom, id] of Object.entries(PROD)) {
    const r = await notion('GET', `/data_sources/${id}`);
    if (r.status !== 404) {
      noter('0. Isolement du jeton', 'KO', `la base de production ${nom} est visible (HTTP ${r.status}). Arrêt immédiat.`);
      return false;
    }
  }
  noter('0. Isolement du jeton', 'OK', 'aucune base de production visible');
  return true;
}

async function t1Utilisateurs() {
  const r = await notion('GET', '/users?page_size=100');
  if (r.status !== 200) return noter('1. Liste des utilisateurs', 'KO', `HTTP ${r.status} ${r.json.code || ''}`);
  const personnes = r.json.results.filter((u) => u.type === 'person');
  const avecEmail = personnes.filter((u) => u.person && u.person.email).length;
  // On n'écrit aucune adresse dans le journal : seulement des comptes.
  noter('1. E-mails des utilisateurs', avecEmail > 0 ? 'OK' : 'KO',
    `${avecEmail} utilisateurs sur ${personnes.length} ont leur e-mail lisible (nécessaire pour relier le compte Microsoft à Notion)`);
}

async function t2NumeroAuto() {
  const r = await creerOccupation('TEST API numéro auto', '2027-05-01', '2027-05-10');
  if (r.status !== 200) return noter('2. Numéro auto à la création', 'KO', `création refusée HTTP ${r.status} ${r.json.message || ''}`);
  const uid = r.json.properties['ID auto'] && r.json.properties['ID auto'].unique_id;
  noter('2. Numéro auto à la création', uid && uid.number ? 'OK' : 'KO',
    uid ? `numéro ${uid.prefix || ''}-${uid.number} renvoyé directement par la création` : 'numéro absent de la réponse');
}

async function t3Disponibilite() {
  // Période demandée : 05/01/2027 → 01/03/2027 sur TEST-CHOIS-03 (occupée à partir du 15/02/2027).
  const r = await notion('POST', `/data_sources/${BAC.occupations}/query`, {
    filter: {
      and: [
        { property: 'CHAMBRES', relation: { contains: BAC.chambreChois03 } },
        { property: 'Statut saisie', select: { does_not_equal: 'Annulée' } },
        { property: 'Date Entrée', date: { before: '2027-03-01' } },
        { or: [
          { property: 'Date Sortie', date: { is_empty: true } },
          { property: 'Date Sortie', date: { after: '2027-01-05' } },
        ] },
      ],
    },
  });
  if (r.status !== 200) return noter('3. Requête de disponibilité', 'KO', `HTTP ${r.status} ${r.json.message || ''}`);
  const titres = r.json.results.map((p) => p.properties['N° OCC'].title.map((t) => t.plain_text).join(''));
  noter('3. Requête de disponibilité', titres.includes('TEST OCC B') ? 'OK' : 'KO',
    `chevauchements trouvés : ${titres.join(', ') || 'aucun'} (attendu : TEST OCC B)`);
}

async function t4OptionInconnue() {
  const r = await notion('PATCH', `/pages/${BAC.seniorOdette}`, {
    properties: { 'Niveau AIDE': { select: { name: 'AIDE 3' } } },
  });
  if (r.status === 200) {
    noter('4. Option de liste inconnue', 'INFO', "l'API A CRÉÉ l'option AIDE 3 sans prévenir : l'application doit contrôler chaque valeur avant d'écrire");
    await notion('PATCH', `/pages/${BAC.seniorOdette}`, { properties: { 'Niveau AIDE': { select: { name: 'AIDE 1' } } } });
  } else {
    noter('4. Option de liste inconnue', 'INFO', `l'API refuse l'option inconnue (HTTP ${r.status} ${r.json.code || ''})`);
  }
}

async function t5Archivage() {
  const r = await creerOccupation('TEST API archivage', '2027-06-01', '2027-06-02');
  if (r.status !== 200) return noter('5. Archivage', 'KO', `création refusée HTTP ${r.status}`);
  const a = await notion('PATCH', `/pages/${r.json.id}`, { archived: true });
  const lu = await notion('GET', `/pages/${r.json.id}`);
  noter('5. Archivage', 'INFO',
    `après archived=true : in_trash=${lu.json.in_trash}, archived=${lu.json.archived} (HTTP ${a.status}). Si in_trash=true, archiver = mettre à la corbeille.`);
}

async function t6RelationsLongues() {
  // 30 occupations reliées au même senior, puis lecture de la relation.
  for (let i = 1; i <= 30; i++) {
    await creerOccupation(`TEST API relation ${i}`, '2028-01-01', '2028-01-02', BAC.seniorJeanne);
    await pause(350); // reste sous ~3 requêtes par seconde
  }
  const page = await notion('GET', `/pages/${BAC.seniorJeanne}`);
  const prop = page.json.properties && page.json.properties.OCCUPATIONS;
  const vus = prop ? prop.relation.length : 0;
  noter('6a. Relation longue (lecture de la fiche)', 'INFO',
    `${vus} liens renvoyés, has_more=${prop && prop.has_more}`);
  // Lecture complète par l'endpoint dédié, page par page.
  let total = 0; let curseur;
  do {
    const q = curseur ? `?start_cursor=${curseur}` : '';
    const r = await notion('GET', `/pages/${BAC.seniorJeanne}/properties/${encodeURIComponent(prop ? prop.id : 'OCCUPATIONS')}${q}`);
    if (r.status !== 200) break;
    total += r.json.results.length;
    curseur = r.json.has_more ? r.json.next_cursor : undefined;
  } while (curseur);
  noter('6b. Relation longue (lecture complète)', total >= 31 ? 'OK' : 'KO', `${total} liens lus au total (attendu : au moins 31)`);
}

async function t7Debit() {
  const statuts = await Promise.all(Array.from({ length: 15 }, () =>
    fetch(`${API}/data_sources/${BAC.chambres}`, {
      headers: { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': VERSION },
    }).then((r) => r.status)));
  const n429 = statuts.filter((s) => s === 429).length;
  noter('7. Limite de débit', 'INFO', `15 requêtes simultanées : ${n429} refusées en 429, ${statuts.filter((s) => s === 200).length} acceptées`);
}

async function t8Automatisation() {
  // Une automatisation Notion « TEST API - page ajoutée » coche « Automatisation OK »
  // à chaque nouvelle page de TEST · OCCUPATIONS. On vérifie qu'elle se déclenche
  // aussi quand c'est l'application (le jeton) qui crée la page.
  const r = await creerOccupation('TEST API automatisation', '2027-07-01', '2027-07-02');
  if (r.status !== 200) return noter('8. Automatisation Notion', 'KO', `création refusée HTTP ${r.status}`);
  const debut = Date.now();
  while (Date.now() - debut < 90000) {
    await pause(5000);
    const lu = await notion('GET', `/pages/${r.json.id}`);
    const coche = lu.json.properties && lu.json.properties['Automatisation OK'] && lu.json.properties['Automatisation OK'].checkbox;
    if (coche) {
      return noter('8. Automatisation Notion', 'OK', `déclenchée sur une page créée par l'application, en ${Math.round((Date.now() - debut) / 1000)} s environ`);
    }
  }
  noter('8. Automatisation Notion', 'KO', "pas déclenchée en 90 s sur une page créée par l'application : les e-mails et actions automatiques devront être faits par l'application");
}

async function nettoyer() {
  let n = 0;
  for (const id of crees) {
    const r = await notion('PATCH', `/pages/${id}`, { in_trash: true });
    if (r.status === 200) n++;
    await pause(350);
  }
  noter('Nettoyage', 'INFO', `${n} fiches de test mises à la corbeille sur ${crees.length}`);
}

async function publier() {
  const date = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });
  const blocs = [
    { object: 'block', type: 'heading_3', heading_3: { rich_text: [{ text: { content: `Tests avec le jeton de l'application (${date})` } }] } },
    ...resultats.map((r) => ({
      object: 'block', type: 'bulleted_list_item',
      bulleted_list_item: { rich_text: [{ text: { content: `[${r.statut}] ${r.test} : ${r.detail}` } }] },
    })),
  ];
  const r = await notion('PATCH', `/blocks/${BAC.page}/children`, { children: blocs });
  console.log(r.status === 200 ? 'Résultats ajoutés à la page du bac à sable.' : `Écriture des résultats refusée : HTTP ${r.status}`);
}

async function main() {
  if (!TOKEN) {
    console.error('Secret NOTION_TEST_TOKEN absent.');
    process.exit(1);
  }
  if (!(await t0Isolement())) process.exit(1);
  try {
    await t1Utilisateurs();
    await t2NumeroAuto();
    await t3Disponibilite();
    await t4OptionInconnue();
    await t5Archivage();
    await t6RelationsLongues();
    await t7Debit();
    await t8Automatisation();
  } catch (e) {
    noter('Erreur inattendue', 'KO', String(e && e.message));
  } finally {
    await nettoyer();
    await publier();
  }
  if (resultats.some((r) => r.statut === 'KO')) process.exitCode = 1;
}

main();
