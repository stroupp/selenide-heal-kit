#!/usr/bin/env node
// Test id audit for one React page.
//
//   node tools/audit-testids.mjs --ui <ui project root> --entry <page file> [--page <name>]
//   node tools/audit-testids.mjs --apply [--plan <plan.json>]
//
// Audit: scans the page file and every local component it imports (and what those import), lists
// each element a test would touch, which already have a test id and which do not, and proposes ids
// by the standard in heal.config.json (testIdFormat, testIdPrefix, testIdTypes).
// The result is written to target/flow/testid-plan.json. Edit "proposed" (and "apply") there, then
// run --apply to insert the approved ids into the React source. Nothing is changed without --apply.
//
// Sub components: a local component used once on the page gets ids on its own elements. One used
// several times (or in a list) does not, because fixed ids would repeat; there the id is passed in
// at each place of use and the component has to forward it.
//
// The audit also records every component it meets (name, package, props passed) in the component
// catalog; see tools/catalog.mjs.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { declaredProps, recordUsages } from './catalog.mjs';
import { config, ensureDir, flowDir, journal, loadEnv, parseArgs, recordObstacle, runLog, startRun } from './lib.mjs';
import { buildId, conformance, reservedWords, slugTokens } from './naming.mjs';

loadEnv();
startRun('audit');
const settings = config();
const TEST_ID = settings.testIdAttribute;
const EXTRA_KINDS = Object.entries(settings.extraComponentKinds).map(([kind, pattern]) => [kind, new RegExp(pattern, 'i')]);
const ASSERTABLE = new RegExp(settings.assertableClassPattern, 'i');
const { options } = parseArgs();
const planFile = path.resolve(options.plan ?? path.join(flowDir, 'testid-plan.json'));

if (options.apply) {
  applyPlan();
} else {
  audit();
}

function audit() {
  if (!options.entry) {
    console.error('Kullanım: node tools/audit-testids.mjs --ui <ui kökü> --entry <sayfa dosyası> [--page <ad>]');
    process.exit(2);
  }
  const uiRoot = path.resolve(options.ui ?? process.env.HEAL_UI_ROOT ?? process.cwd());
  const entry = path.resolve(uiRoot, options.entry);
  if (!existsSync(entry)) {
    recordObstacle({ step: 1, kind: 'sayfa-dosyasi-yok', command: 'audit-testids', detail: `Entry file not found: ${entry}` });
    process.exit(1);
  }

  const page = slugTokens(options.page ?? defaultPageName(entry)).join('-');
  const files = collectFiles(entry);
  const imports = new Map(files.map(file => [file, importsOf(file)]));
  const idFromUsage = new Set();
  const uses = usageCounts(files, imports, idFromUsage);

  const usages = [];
  const items = files.flatMap(file => scanFile({
    file, isEntry: file === entry, page, uiRoot, imports: imports.get(file), uses, usages, idFromUsage
  }));
  dedupeProposals(items);

  // Component catalog: usages of this page, and the props each package component declares.
  const declared = {};
  for (const usage of usages) {
    const key = `${usage.source}/${usage.name}`;
    if (key in declared || ['yerel', 'custom-element', 'bilinmiyor'].includes(usage.source)) continue;
    declared[key] = declaredProps(uiRoot, usage.source, usage.name);
  }
  for (const usage of usages) {
    usage.id = items.find(item => item.usage === usage.ref)?.existing ?? items.find(item => item.usage === usage.ref)?.proposed;
    delete usage.ref;
  }
  for (const item of items) delete item.usage;
  recordUsages(page, usages, declared);

  const count = status => items.filter(item => item.status === status).length;
  const missing = items.filter(item => ['missing', 'component', 'inside-component'].includes(item.status)).length;
  const summary = {
    total: items.length,
    ok: count('ok'),
    dynamic: count('dynamic'),
    nonconforming: count('nonconforming'),
    missing
  };
  const mode = missing > 0 ? 'tam' : 'id-hazir';
  const plan = { page, uiRoot, entry: rel(uiRoot, entry), files: files.map(file => rel(uiRoot, file)), mode, summary, items };

  ensureDir(path.dirname(planFile));
  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');

  console.log(`Sayfa: ${page} | taranan dosya: ${files.length} | eleman: ${summary.total}`);
  console.log(`Test-id var: ${summary.ok + summary.dynamic} | kurala uymayan: ${summary.nonconforming} | eksik: ${summary.missing}`);
  console.log(`Kural: ${settings.testIdFormat}${settings.testIdPrefix ? `, önek "${settings.testIdPrefix}"` : ', önek yok'}`);
  console.log('');
  console.log('| Dosya:satır | Eleman | Durum | Mevcut / önerilen id | Not |');
  console.log('|---|---|---|---|---|');
  for (const item of items) {
    const id = item.existing ?? item.proposed;
    console.log(`| ${item.file}:${item.line} | <${item.tag}> ${item.kind} | ${item.status} | \`${id}\` | ${item.note ?? ''} |`);
  }
  console.log('');
  const libraries = [...new Set(usages.filter(usage => !['yerel', 'bilinmiyor'].includes(usage.source)).map(usage => `${usage.source}/${usage.name}`))];
  if (libraries.length > 0) {
    console.log(`Karşılaşılan kütüphane bileşenleri: ${libraries.join(', ')}`);
    console.log('Ayrıntı: node tools/rapor.mjs --bilesenler');
  }
  console.log(`Önerilen mod: ${mode}${mode === 'id-hazir' ? ' (test-id adımlarını atla, doğrudan test üret)' : ' (önerilen id\'leri gözden geçir, onaylat, sonra --apply)'}`);
  console.log(`Plan: ${path.relative(process.cwd(), planFile)}`);
  runLog(files.map(file => `${rel(uiRoot, file)}  kullanim=${uses.get(file) ?? '-'}`).join('\n'), 'taranan dosyalar ve sayfadaki kullanim sayilari');
  journal({
    tool: 'audit', page, files: files.length, ...summary,
    unnamed: items.filter(item => /ad çıkarılamadı/.test(item.note ?? '')).length,
    subFiles: files.length - 1,
    components: new Set(usages.map(usage => `${usage.source}/${usage.name}`)).size,
    mode
  });
}

function applyPlan() {
  const plan = JSON.parse(readFileSync(planFile, 'utf8'));
  const byFile = new Map();
  for (const item of plan.items) {
    if (item.apply && !item.applied && !item.existing) {
      byFile.set(item.file, [...(byFile.get(item.file) ?? []), item]);
    }
  }

  let inserted = 0;
  for (const [file, items] of byFile) {
    const absolute = path.resolve(plan.uiRoot, file);
    let source = readFileSync(absolute, 'utf8');
    // Insert from the end of the file backwards so earlier offsets stay valid.
    for (const item of items.sort((a, b) => b.insertAt - a.insertAt)) {
      const opening = `<${item.tag}`;
      if (source.slice(item.insertAt - opening.length, item.insertAt) !== opening) {
        recordObstacle({ step: 3, kind: 'plan-eskimis', command: 'audit-testids --apply', detail: `${file}:${item.line} no longer matches the plan. Run the audit again.` });
        process.exit(1);
      }
      const attribute = item.proposedExpr ? ` ${TEST_ID}={${item.proposedExpr}}` : ` ${TEST_ID}="${item.proposed}"`;
      source = source.slice(0, item.insertAt) + attribute + source.slice(item.insertAt);
      item.applied = true;
      inserted++;
      console.log(`+ ${file}:${item.line} <${item.tag}> ${attribute.trim()}`);
    }
    writeFileSync(absolute, source, 'utf8');
  }

  writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  const skipped = plan.items.filter(item => !item.existing && !item.applied);
  journal({ tool: 'apply', page: plan.page, inserted, files: byFile.size, skipped: skipped.length });
  console.log(`\n${inserted} test-id eklendi (${byFile.size} dosya).`);
  if (skipped.length > 0) {
    console.log(`${skipped.length} eleman eklenmedi (apply: false): ${skipped.map(item => `${item.file}:${item.line}`).join(', ')}`);
  }
}

// ---------- files and imports ----------

function collectFiles(entry) {
  const seen = [entry];
  for (let i = 0; i < seen.length && seen.length < 80; i++) {
    for (const { specifier } of importsOf(seen[i]).list) {
      if (!specifier.startsWith('.')) continue;
      const resolved = resolveImport(path.dirname(seen[i]), specifier);
      if (resolved && !seen.includes(resolved) && hasJsx(resolved)) {
        seen.push(resolved);
      }
    }
  }
  return seen;
}

/** Import statements of a file: which local name comes from which module. */
function importsOf(file) {
  const source = readFileSync(file, 'utf8');
  const list = [];
  const names = new Map(); // local name -> specifier
  for (const match of source.matchAll(/import\s+(?:([^'"]*?)\s+from\s+)?['"]([^'"]+)['"]/g)) {
    const [, clause = '', specifier] = match;
    list.push({ specifier });
    const named = /\{([^}]*)\}/.exec(clause)?.[1] ?? '';
    for (const part of named.split(',')) {
      const local = part.trim().split(/\s+as\s+/).pop();
      if (local) names.set(local, specifier);
    }
    const rest = clause.replace(/\{[^}]*\}/, '');
    const namespace = /\*\s+as\s+(\w+)/.exec(rest)?.[1];
    if (namespace) names.set(namespace, specifier);
    const fallback = rest.replace(/\*\s+as\s+\w+/, '').replace(/,/g, ' ').trim().split(/\s+/)[0];
    if (fallback && /^[A-Za-z_]\w*$/.test(fallback)) names.set(fallback, specifier);
  }
  return { list, names, dir: path.dirname(file) };
}

/** How often the components of each scanned file are used on the page (JSX tags over all scanned files). */
function usageCounts(files, imports, idFromUsage) {
  const counts = new Map();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const { names, dir } = imports.get(file);
    for (const [name, specifier] of names) {
      if (!specifier.startsWith('.')) continue;
      const target = resolveImport(dir, specifier);
      if (!target || !files.includes(target)) continue;
      const tags = [...source.matchAll(new RegExp(`<${name}(?=[\\s/>.])`, 'g'))];
      // A tag inside .map(...) or with a key is rendered several times.
      const repeated = tags.some(tag => /\.map\(\s*[^)]*=>\s*[({]?\s*$/.test(source.slice(Math.max(0, tag.index - 80), tag.index)) || /\bkey=/.test(source.slice(tag.index, tag.index + 200).split('>')[0]));
      counts.set(target, (counts.get(target) ?? 0) + tags.length + (repeated ? 1 : 0));
      // The place of use already passes a test id in: the component forwards it, so nothing is added inside.
      if (tags.some(tag => source.slice(tag.index, tag.index + 400).split('>')[0].includes(`${TEST_ID}=`))) idFromUsage.add(target);
    }
  }
  return counts;
}

function resolveImport(dir, specifier) {
  const base = path.resolve(dir, specifier);
  const tries = [base, ...['.tsx', '.jsx', '.ts', '.js'].map(ext => base + ext), ...['.tsx', '.jsx', '.ts', '.js'].map(ext => path.join(base, `index${ext}`))];
  return tries.find(file => existsSync(file) && /\.(tsx|jsx|ts|js)$/.test(file));
}

function hasJsx(file) {
  const source = readFileSync(file, 'utf8');
  return /<[A-Za-z][\w.-]*[\s/>]/.test(source) && /\breturn\b|=>\s*\(?\s*</.test(source);
}

function packageOf(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

// ---------- scanning ----------

function scanFile({ file, isEntry, page, uiRoot, imports, uses, usages, idFromUsage }) {
  const source = readFileSync(file, 'utf8');
  const items = [];
  const rootIndex = isEntry ? firstReturnedTag(source) : -1;
  const singleUse = isEntry || (uses.get(file) ?? 1) <= 1;
  // Ids inside a sub component are named after the component, unless the settings say otherwise.
  const segment = isEntry || settings.subComponentSegment === 'page' ? page : slugTokens(defaultPageName(file)).join('-');

  for (const match of source.matchAll(/<([A-Za-z][\w.-]*)(?=[\s/>])/g)) {
    if (/[\w)\]]/.test(source[match.index - 1] ?? '')) continue; // generics, comparisons
    const tag = parseTag(source, match.index);
    if (!tag) continue;

    const existing = tag.attrs[TEST_ID];
    const isRoot = match.index === rootIndex;
    const kind = isRoot ? 'page' : kindOf(tag);
    const isComponent = /^[A-Z]/.test(tag.name) || tag.name.includes('-');

    // Where the component comes from: a package, a local file, or a custom element.
    let source_ = 'bilinmiyor';
    let localTarget;
    if (isComponent) {
      const specifier = imports.names.get(tag.name.split('.')[0]);
      if (specifier?.startsWith('.')) {
        source_ = 'yerel';
        localTarget = resolveImport(imports.dir, specifier);
      } else if (specifier) {
        source_ = packageOf(specifier);
      } else if (tag.name.includes('-')) {
        source_ = 'custom-element';
      }
      const usage = {
        ref: `${file}:${match.index}`,
        name: tag.name,
        source: source_,
        kind,
        children: !tag.selfClosing,
        props: Object.entries(tag.attrs).filter(([name]) => name !== TEST_ID).map(([name, value]) => ({ n: name, k: propKind(name, value) }))
      };
      // A tag whose origin is unknown and that looks like nothing testable is a variable, not a component (<Component />).
      if (source_ !== 'bilinmiyor' || kind) usages.push(usage);
    }

    if (!existing && !kind) continue;

    const item = {
      file: rel(uiRoot, file),
      line: source.slice(0, match.index).split('\n').length,
      tag: tag.name,
      kind: kind ?? 'element',
      insertAt: tag.nameEnd
    };
    if (isComponent) item.usage = `${file}:${match.index}`;

    if (existing) {
      if (typeof existing.literal === 'string') {
        item.existing = existing.literal;
        const problem = conformance(existing.literal);
        item.status = problem ? 'nonconforming' : 'ok';
        if (problem) item.note = problem;
      } else {
        item.existing = `{${existing.expr}}`;
        item.status = 'dynamic';
        item.note = 'çalışma zamanında üretiliyor';
      }
      items.push(item);
      continue;
    }

    // A local component that is used once gets ids on its own elements, not on the tag that renders it.
    if (isComponent && localTarget && uses.has(localTarget) && uses.get(localTarget) <= 1) continue;

    const reserved = reservedWords(segment, item.kind);
    const rawHint = isRoot ? [] : slugTokens(hintFor(source, match.index, tag));
    const hint = rawHint.filter(token => !reserved.has(token));
    item.proposed = buildId({ page: segment, kind: item.kind, name: hint.slice(0, 3) });
    // A container named like its component (the "Contact" fieldset of ContactSection) needs no further name.
    if (hint.length === 0 && !isRoot && !(rawHint.length > 0 && ['fieldset', 'form', 'table', 'nav', 'dialog', 'modal'].includes(item.kind))) {
      item.note = 'ad çıkarılamadı, elle adlandır';
    }

    if (tag.attrs.key?.expr) {
      const listKind = ['row', 'cell'].includes(item.kind) ? item.kind : 'item';
      item.kind = listKind;
      item.proposedExpr = `\`${buildId({ page: segment, kind: listKind, name: '§' }).replace('§', `\${${tag.attrs.key.expr}}`)}\``;
      item.proposed = buildId({ page: segment, kind: listKind, name: '§' }).replace('§', `<${tag.attrs.key.expr}>`);
      item.note = 'liste elemanı, id anahtardan üretilir';
    }

    if (isComponent) {
      item.status = 'component';
      item.apply = true;
      item.note = [item.note, `${source_ === 'yerel' ? 'yerel bileşen' : source_}: bu prop'u DOM'a aktarmalı; adım 7 doğrular`].filter(Boolean).join('; ');
    } else if (idFromUsage.has(file)) {
      item.status = 'inside-component';
      item.apply = false;
      item.note = [item.note, 'id kullanım yerinden veriliyor; bileşen onu bu elemana aktarmalı'].filter(Boolean).join('; ');
    } else if (!singleUse) {
      item.status = 'inside-component';
      item.apply = false;
      item.note = [item.note, `bileşen sayfada ${uses.get(file)} kez kullanılıyor: sabit id tekrar eder, id kullanım yerinden gelmeli`].filter(Boolean).join('; ');
    } else {
      item.status = 'missing';
      item.apply = true;
      if (!isEntry) item.note = [item.note, 'alt bileşen (tek kullanım)'].filter(Boolean).join('; ');
    }
    items.push(item);
  }
  return items;
}

/** What kind of value a prop got: only the kind is kept, never the value. */
function propKind(name, value) {
  if (name === '...') return 'yayma';
  if (value.literal === true) return 'bayrak';
  if (typeof value.literal === 'string') return 'metin';
  const expr = value.expr ?? '';
  if (/^on[A-Z]/.test(name) || /=>/.test(expr) || /^(handle|on)[A-Z]/.test(expr)) return 'fonksiyon';
  if (/^(true|false)$/.test(expr)) return 'bayrak';
  if (/^-?\d+(\.\d+)?$/.test(expr)) return 'sayi';
  if (/^\{/.test(expr)) return 'nesne';
  if (/^\[/.test(expr)) return 'dizi';
  if (/^</.test(expr)) return 'jsx';
  return 'ifade';
}

function firstReturnedTag(source) {
  const match = /\breturn\s*\(?\s*</.exec(source);
  return match ? match.index + match[0].length - 1 : -1;
}

/** Parses a JSX opening tag starting at "<". Returns undefined when the text is not JSX. */
function parseTag(source, start) {
  const name = /^<([A-Za-z][\w.-]*)/.exec(source.slice(start, start + 120))[1];
  const nameEnd = start + 1 + name.length;
  const attrs = {};
  let i = nameEnd;

  while (i < source.length) {
    while (/\s/.test(source[i])) i++;
    if (source[i] === '>') return { name, nameEnd, end: i + 1, selfClosing: false, attrs };
    if (source.startsWith('/>', i)) return { name, nameEnd, end: i + 2, selfClosing: true, attrs };
    if (source[i] === '{') {
      const close = matchBrace(source, i);
      if (close < 0) return undefined;
      if (/^\{\s*\.\.\./.test(source.slice(i, i + 12))) attrs['...'] = { expr: 'spread' };
      i = close + 1;
      continue;
    }
    const attribute = /^[A-Za-z_][\w:.-]*/.exec(source.slice(i, i + 120));
    if (!attribute) return undefined;
    i += attribute[0].length;
    while (/\s/.test(source[i])) i++;
    if (source[i] !== '=') {
      attrs[attribute[0]] = { literal: true };
      continue;
    }
    i++;
    while (/\s/.test(source[i])) i++;
    if (source[i] === '"' || source[i] === "'") {
      const close = source.indexOf(source[i], i + 1);
      if (close < 0) return undefined;
      attrs[attribute[0]] = { literal: source.slice(i + 1, close) };
      i = close + 1;
    } else if (source[i] === '{') {
      const close = matchBrace(source, i);
      if (close < 0) return undefined;
      attrs[attribute[0]] = { expr: source.slice(i + 1, close).trim() };
      i = close + 1;
    } else {
      return undefined;
    }
  }
  return undefined;
}

function matchBrace(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const char = source[i];
    if (char === '"' || char === "'" || char === '`') {
      i = skipString(source, i);
    } else if (char === '{') {
      depth++;
    } else if (char === '}' && --depth === 0) {
      return i;
    }
  }
  return -1;
}

function skipString(source, open) {
  for (let i = open + 1; i < source.length; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === source[open]) return i;
  }
  return source.length;
}

function kindOf(tag) {
  const { name, attrs } = tag;
  const type = typeof attrs.type?.literal === 'string' ? attrs.type.literal : '';
  const role = typeof attrs.role?.literal === 'string' ? attrs.role.literal : '';
  const handler = Object.keys(attrs).find(attribute => /^on[A-Z]/.test(attribute));

  if (name === 'input') return type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' : /submit|button/.test(type) ? 'button' : 'input';
  if (name === 'textarea') return 'input';
  if (name === 'select') return 'select';
  if (name === 'button') return 'button';
  if (name === 'a') return 'link';
  if (name === 'table') return 'table';
  if (name === 'form') return 'form';
  if (name === 'fieldset') return 'fieldset';
  if (name === 'nav') return 'nav';
  if (name === 'dialog' || role === 'dialog') return 'dialog';
  if (name === 'tr' && attrs.key?.expr) return 'row';

  if (/[A-Z]/.test(name[0]) || name.includes('-')) {
    const extra = EXTRA_KINDS.find(([, pattern]) => pattern.test(name));
    if (extra) return extra[0];
    if (/button|btn/i.test(name)) return 'button';
    if (/checkbox|switch|toggle/i.test(name)) return 'checkbox';
    if (/radio/i.test(name)) return 'radio';
    if (/select|dropdown|combo/i.test(name)) return 'select';
    if (/input|field|textbox|textarea|datepicker/i.test(name)) return 'input';
    if (/modal/i.test(name)) return 'modal';
    if (/dialog|drawer|popup/i.test(name)) return 'dialog';
    if (/table|datagrid|grid$/i.test(name)) return 'table';
    if (/menu/i.test(name)) return 'menu';
    if (/link/i.test(name)) return 'link';
    if (/alert|toast|notification|message/i.test(name)) return 'message';
    if (attrs.onClick) return 'button';
    if (attrs.onChange) return 'input';
    return undefined;
  }

  // Elements a test asserts on: messages and result panels.
  const className = typeof attrs.className?.literal === 'string' ? attrs.className.literal : '';
  if (/^(alert|status)$/.test(role) || ASSERTABLE.test(className)) {
    if (/error|invalid|danger/i.test(className)) return 'error';
    return ['section', 'div', 'article', 'aside'].includes(name) ? 'panel' : 'message';
  }
  if (attrs.key?.expr) return 'item';
  return handler ? 'button' : undefined;
}

function hintFor(source, start, tag) {
  const literal = attribute => (typeof tag.attrs[attribute]?.literal === 'string' ? tag.attrs[attribute].literal : undefined);
  const identifier = attribute => {
    const expr = tag.attrs[attribute]?.expr;
    return expr && /^[A-Za-z_]\w*$/.test(expr) ? expr.replace(/^(handle|on|set)(?=[A-Z])/, '') : undefined;
  };
  const placeholder = literal('placeholder');
  const className = literal('className');

  return [
    literal('aria-label'),
    literal('name'),
    literal('label'),
    literal('title'),
    labelText(source, start, tag),
    tag.name === 'fieldset' ? /^\s*<legend[^>]*>([^<{]+)</.exec(source.slice(tag.end, tag.end + 200))?.[1] : undefined,
    tag.selfClosing ? undefined : innerText(source, tag),
    identifier('onClick') ?? identifier('onSubmit'),
    placeholder && !/^[\d\s.,]+$/.test(placeholder) ? placeholder : undefined,
    literal('id'),
    identifier('value') ?? identifier('checked'),
    className
  ].find(value => value && slugTokens(value).length > 0) ?? '';
}

function labelText(source, start, tag) {
  const before = source.slice(Math.max(0, start - 400), start);
  const open = before.lastIndexOf('<label');
  if (open < 0 || before.indexOf('</label>', open) >= 0) return undefined;
  const leading = plainText(before.slice(before.indexOf('>', open) + 1));
  if (leading) return leading;
  const after = source.slice(tag.end, tag.end + 400);
  const close = after.indexOf('</label>');
  return close >= 0 ? plainText(after.slice(0, close)) : undefined;
}

function innerText(source, tag) {
  const close = source.indexOf(`</${tag.name}>`, tag.end);
  return close >= 0 && close - tag.end < 300 ? plainText(source.slice(tag.end, close)) : undefined;
}

function plainText(jsx) {
  return jsx.replace(/<[^>]*>/g, ' ').replace(/\{[^{}]*\}/g, ' ').replace(/\s+/g, ' ').trim();
}

function dedupeProposals(items) {
  const used = new Map();
  for (const item of items) {
    const id = item.existing ?? item.proposed;
    if (item.proposedExpr || !id) continue;
    const seen = used.get(id) ?? 0;
    used.set(id, seen + 1);
    if (seen > 0) {
      if (item.existing) {
        item.note = [item.note, 'aynı id birden fazla yerde'].filter(Boolean).join('; ');
      } else {
        item.proposed = `${id}-${seen + 1}`;
        item.note = [item.note, 'aynı ad ikinci kez çıktı: sayı yerine anlamlı bir ad verin'].filter(Boolean).join('; ');
      }
    }
  }
}

function defaultPageName(entry) {
  const base = path.basename(entry).replace(/\.\w+$/, '');
  return (/^index$/i.test(base) ? path.basename(path.dirname(entry)) : base).replace(/(Page|Screen|App)$/, '');
}

function rel(root, file) {
  return path.relative(root, file).replaceAll('\\', '/');
}
