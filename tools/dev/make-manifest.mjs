#!/usr/bin/env node
// Writes tools/manifest.json: a fingerprint of every kit file as released.
// tools/rapor.mjs compares the files on a machine with it and lists which were edited there and
// which original lines changed, without showing any code. Run before every release:
//
//   node tools/dev/make-manifest.mjs

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { KIT_VERSION, kitFiles, lineHashes, testsRoot } from '../lib.mjs';

const files = {};
for (const file of kitFiles().filter(name => !name.startsWith('tools/dev/'))) {
  files[file] = lineHashes(file).join('');
}
writeFileSync(path.join(testsRoot, 'tools', 'manifest.json'), `${JSON.stringify({ kit: KIT_VERSION, files }, null, 1)}\n`, 'utf8');
console.log(`manifest.json: kit ${KIT_VERSION}, ${Object.keys(files).length} dosya`);
