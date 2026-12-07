#!/usr/bin/env node
// Adds one event to the journal. Used by the VS Code extension, which has no other way to write there.
//
//   node tools/olay.mjs --tool eklenti --status aktif [--detail "..."]
import { journal, parseArgs } from './lib.mjs';

const { options } = parseArgs();
if (typeof options.tool !== 'string' || typeof options.status !== 'string') {
  console.error('Kullanim: node tools/olay.mjs --tool <ad> --status <durum> [--detail "<metin>"]');
  process.exit(2);
}
journal({ tool: options.tool.slice(0, 20), status: options.status.slice(0, 40), detail: typeof options.detail === 'string' ? options.detail.slice(0, 200) : undefined });
