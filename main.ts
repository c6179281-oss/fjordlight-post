// Fjordlight Post — make.fun entry program (Node 22, standard library only).
//
// The game is the static site in game/ (index.html plus ES modules, no library, no
// network requests). This program hands it in: it copies game/ and screenshots/ from
// beside this file into the output directory (MAKEFUN_OUTPUT_DIR, or /output in the
// grader) and writes dossier.json there with the vendored make.fun library, so the
// judge reads exactly the source and screenshots that were submitted.
//
// Local check:  MAKEFUN_OUTPUT_DIR=/tmp/fjordlight-out node main.ts
// Play locally: node serve.ts   then open the printed localhost address.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Copy the playable game and its screenshots verbatim; nothing is built or fetched.
mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's caps for this bounty: dossier text budget, at most 4 screenshots of
// 256 KiB each, and generous bounds on the game tree. Passing them here means a local
// run refuses exactly what the scorer would refuse, before anything is submitted.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`Fjordlight Post: game/ and screenshots/ copied to ${out}`);
  console.log(`dossier.json written (${dossier.length} bytes)`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`Fjordlight Post: dossier refused — ${err.message}`);
    console.error('Fix the named cap locally; the grader would refuse the same entry.');
    process.exitCode = 1;
  } else {
    throw err;
  }
}
