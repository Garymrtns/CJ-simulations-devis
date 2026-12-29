# Simulations de reste à charge — Chez Jeannette

Application interne de génération des simulations, connectée à Notion.

## Ce que fait chaque fichier

- `index.html` — l'application. Aucune donnée tarifaire à l'intérieur.
- `netlify/functions/grille.js` — lit CHAMBRES et MAISONS dans Notion, renvoie la grille
  (maisons en RUN, RAMP-UP et PRE-OUVERTURE, bâtiments A et B regroupés, chambres jeunes écartées).
- `netlify/functions/devis.js` — fabrique le PDF (recto : simulation, verso : aides mobilisables)
  et crée la ligne dans DEVIS / SIMULATIONS. Les montants sont ceux composés par l'application.
- `sw.js` — permet l'ouverture hors réseau.
- `netlify.toml` — indique à Netlify où sont le site et les fonctions.

Le jeton Notion vit uniquement dans les variables d'environnement Netlify.
Il n'est jamais envoyé au navigateur.

## Variables d'environnement à définir dans Netlify

| Nom | Valeur |
|---|---|
| `NOTION_TOKEN` | jeton de l'intégration interne Notion (commence par `ntn_`) |
| `MOT_DE_PASSE` | mot de passe partagé de l'équipe commerciale |

## Identifiants Notion utilisés

- CHAMBRES : `31a70343-bf38-80a4-b544-000b590d9dab`
- MAISONS PARTAGÉES : `1fc70343-bf38-80c7-9835-000b6257ed39`
- DEVIS / SIMULATIONS : `2ae70343-bf38-802d-9627-000b5df4e3eb`

Ce sont des identifiants de *data source*, requis par l'API Notion depuis la
version 2025-09-03. Si une base est recréée, ils changent.

## Après une revalorisation tarifaire

Rien à faire. La grille est relue dans Notion toutes les dix minutes.

## L'Application (branche `application`)

Nouvelle version aux couleurs de la charte 2026, destinée à remplacer ce simulateur en janvier 2027. Phase de bascule : seul le module Devis est ouvert, identique au simulateur en production (vérifié par `tests/devis-identique.test.mjs`), avec en plus l'e-mail d'information CODIR. Documentation : `docs/CHARTE.md`, `docs/NOTIFICATIONS.md`.

Tests : `npm install` puis `node --test tests/*.test.mjs`.
