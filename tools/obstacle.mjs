#!/usr/bin/env node
// Adds an obstacle record by hand (used by Copilot when it gives up on a step).
//
//   node tools/obstacle.mjs --step 5 --kind derleme-hatasi --detail "..." [--tried "..."] [--command "..."]
import { parseArgs, recordObstacle, startRun } from './lib.mjs';

startRun('engel');

const { options } = parseArgs();
if (!options.step || !options.kind || !options.detail) {
  console.error('Kullanım: node tools/obstacle.mjs --step <adım> --kind <sınıf> --detail "<hata metni>" [--tried "<denenen>"] [--command "<komut>"]');
  process.exit(2);
}

recordObstacle({
  step: options.step,
  kind: options.kind,
  command: options.command,
  detail: options.detail,
  tried: options.tried
});
