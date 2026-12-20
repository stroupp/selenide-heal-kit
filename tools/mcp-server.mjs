#!/usr/bin/env node
// MCP server that exposes the flow scripts as tools (stdio, no dependencies).
// VS Code starts it from .vscode/mcp.json; Copilot agent mode then calls the tools directly instead
// of typing terminal commands. Each tool runs one script from tools/ and returns its output.
//
// The protocol is JSON-RPC 2.0, one JSON message per line on stdin/stdout. Nothing else may be
// written to stdout; diagnostics go to stderr.

import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { journal, KIT_VERSION, testsRoot } from './lib.mjs';

const text = description => ({ type: 'string', description });

const TOOLS = [
  {
    name: 'heal_doctor',
    group: 'heal_setup',
    action: 'doctor',
    description: 'Check that this machine can run the UI test flow (Java, Maven, browser driver, hook, heal.env, local LLM) and list how to fix what is missing. Run this first on a new machine.',
    properties: { runTests: { type: 'boolean', description: 'Also run the whole test suite once (slow).' } },
    command: input => ['doctor.mjs', ...(input.runTests ? ['--run'] : [])]
  },
  {
    name: 'heal_audit_testids',
    group: 'heal_testids',
    action: 'audit',
    description: 'Scan one React page file and every local component it imports (sub components included). Lists the elements a test would touch, which already have a test id, which are missing, proposes ids by the naming standard in heal.config.json, records every component it meets in the component catalog, recommends a flow mode, and writes target/flow/testid-plan.json. Changes nothing.',
    properties: {
      entry: text('Page file, absolute or relative to the UI project root.'),
      page: text('Page name used as the test id prefix, for example "cards".'),
      uiRoot: text('UI project root. Defaults to HEAL_UI_ROOT from heal.env.')
    },
    required: ['entry'],
    command: input => ['audit-testids.mjs', '--entry', input.entry, ...(input.page ? ['--page', input.page] : []), ...(input.uiRoot ? ['--ui', input.uiRoot] : [])]
  },
  {
    name: 'heal_apply_testids',
    group: 'heal_testids',
    action: 'apply',
    description: 'Insert the approved test ids from target/flow/testid-plan.json into the React source. This edits the UI project: call it only after the user approved the list.',
    properties: {},
    command: () => ['audit-testids.mjs', '--apply']
  },
  {
    name: 'heal_step_catalog',
    description: 'List the existing Cucumber step definitions, Page Objects and feature files of the test project, so new tests reuse them.',
    properties: {},
    command: () => ['step-catalog.mjs']
  },
  {
    name: 'heal_run_and_heal',
    description: 'Run the Cucumber/Selenide tests and heal missing locators. Other failures are classified (compile error, undefined step, assertion, browser...) and recorded in engeller.md. Patches are kept only if the run ends green. Takes from 30 seconds to several minutes.',
    properties: {
      tags: text('Cucumber tag filter, for example "@cards". Omit to run everything.'),
      apply: { type: 'boolean', description: 'Patch the Page Object and rerun. False only reports the proposal. Default true.' }
    },
    command: input => ['heal.mjs', ...(input.apply === false ? [] : ['--apply']), ...(input.tags ? ['--tags', input.tags] : [])]
  },
  {
    name: 'heal_verify_testids',
    group: 'heal_testids',
    action: 'verify',
    description: 'After a test run, check that every test id in the plan really appeared in the page DOM. Reports ids that are in the React source but never reached the DOM (usually a component that does not forward the prop).',
    properties: {},
    command: () => ['verify-testids.mjs']
  },
  {
    name: 'heal_record_obstacle',
    description: 'Append a record to engeller.md when a step cannot be solved after two attempts. Hosts, IPs, paths, e-mails and long numbers are removed automatically.',
    properties: {
      step: text('Flow step, for example "5 (test yazımı)".'),
      kind: text('Short class of the problem, for example "derleme-hatasi".'),
      detail: text('The error text, last lines are enough.'),
      tried: text('What was tried.')
    },
    required: ['step', 'kind', 'detail'],
    command: input => ['obstacle.mjs', '--step', input.step, '--kind', input.kind, '--detail', input.detail, ...(input.tried ? ['--tried', input.tried] : [])]
  },
  {
    name: 'heal_report',
    group: 'heal_report',
    action: 'summary',
    description: 'Print the status report built from the journal: environment, how often each flow step ran and succeeded, healing outcomes, and the latest obstacles (E01, E02...). Pass an obstacle id to see that obstacle in full. Call it at the end of a flow and show the output to the user.',
    properties: { obstacle: text('Obstacle id such as "E03" to show one obstacle in full. Omit for the summary.') },
    command: input => ['rapor.mjs', ...(input.obstacle ? ['--engel', input.obstacle] : [])]
  },
  {
    name: 'heal_log',
    group: 'heal_report',
    action: 'log',
    description: 'Show the detailed log of one run (full test output, candidate ranking, LLM request and answer). Every tool call writes one; ids look like R0012 and are listed in the status report. Without a run id it lists the logs.',
    properties: {
      run: text('Run id such as "R0012", or "son" for the newest. Omit to list the logs.'),
      page: { type: 'number', description: 'Page of the log. Default: the last page.' },
      search: text('Only lines containing this text.')
    },
    command: input => (input.run
      ? ['rapor.mjs', '--log', input.run, ...(input.page ? ['--sayfa', String(input.page)] : []), ...(input.search ? ['--ara', input.search] : [])]
      : ['rapor.mjs', '--loglar'])
  },
  {
    name: 'heal_components',
    group: 'heal_report',
    action: 'components',
    description: 'Show what the flow learned about the UI components it met (design system components, local components, custom elements): props passed, props the library declares, what the component becomes in the DOM, whether the test id reaches it, which actions tests call on it and what that means for the test. Call it before writing a Page Object for a page that uses library components, and pass a component name for full detail.',
    properties: { name: text('Component name such as "AcmeInput" for full detail. Omit for the list.') },
    command: input => ['rapor.mjs', ...(input.name ? ['--bilesen', input.name] : ['--bilesenler'])]
  },
  {
    name: 'heal_llm_test',
    group: 'heal_setup',
    action: 'llm_test',
    description: 'Try the local LLM with three made-up heal cases: checks the connection, the model list, whether the answers are right, how the model wraps its answer and how long it takes. Sends nothing from the project.',
    properties: {},
    command: () => ['llm-test.mjs']
  },
  {
    name: 'heal_profile',
    group: 'heal_setup',
    action: 'project_profile',
    description: 'Describe the shape of the test project and the UI project in numbers (runner, locator styles, test id attributes in use, open or closed shadow roots, remote browser). Contains no code or names from the project. Run once after setup and after larger changes.',
    properties: {},
    command: () => ['profil.mjs']
  },
  {
    name: 'heal_db_schema',
    group: 'heal_db',
    action: 'schema',
    description: 'Structure of database tables for writing business tests: column names, types, required columns, keys. Never returns rows. With no tables it shows what was read before. Reaches the database through the test project (TestData.Gateway), so it takes as long as one short test run. Only databases in db.allowedDatabases are accepted.',
    properties: {
      source: text('Name of a data source from heal.config.json (db.sources), for example "musteri". Use this instead of database and schema when the user names a source.'),
      database: text('Database name as the project\'s SQL helper expects it. Not needed with source.'),
      schema: text('Schema (owner) of the tables. Not needed with source.'),
      tables: text('Comma separated table names, for example "CUSTOMER,CARD_LIMIT".')
    },
    command: input => ['db.mjs', '--yapi', ...(input.tables ? [...(input.source ? ['--kaynak', input.source] : ['--db', input.database ?? '', '--sema', input.schema ?? '']), '--tablo', input.tables] : [])]
  },
  {
    name: 'heal_business_status',
    group: 'heal_db',
    action: 'status',
    description: 'Checklist for business tests, in order: data class, kit steps, gateway, allowed databases, named data sources, table structures read, BFF/BE code, rule table and its approval. Says which step is next. Call this first whenever the user asks for a business test, and again after each step.',
    properties: { page: text('Page name, to also check its rule table (is-kurallari/<page>.md).') },
    command: input => ['db.mjs', '--durum', ...(input.page ? ['--sayfa', input.page] : [])]
  },
  {
    name: 'heal_db_sources',
    group: 'heal_db',
    action: 'sources',
    description: 'The named data sources (name -> database and schema) the user defined in the panel. Use the name the user says; never guess a database or schema.',
    properties: {},
    command: () => ['db.mjs', '--kaynaklar']
  },
  {
    name: 'heal_db_check',
    group: 'heal_db',
    action: 'check',
    description: 'Tests the database connection of the named data sources (or one) with the kit\'s own read-only probe (tnsnames.ora alias; it takes names, never SQL): answers or not, response time, number of tables visible in the schema. Touches no table. Run it after sources are defined and whenever a database error is unclear.',
    properties: { source: text('Name of one data source. Leave out to check all.') },
    command: input => ['db.mjs', '--baglanti', ...(input.source ? ['--kaynak', input.source] : [])]
  },
  {
    name: 'heal_service_record',
    group: 'heal_service',
    action: 'record',
    description: 'Also records the screens of the run for heal_page_profile. Runs the scenarios of a tag while the page is recorded, and returns the profile of every service call the page made: field names, types, list sizes, values of code-like fields, number and date ranges. Identity-like fields are hidden. Use it for business rules that depend on what a service returns. Needs ServiceCalls.java in the test project.',
    properties: { tag: text('Cucumber tag of the page, for example "@accounts".') },
    required: ['tag'],
    command: input => ['servis.mjs', '--kaydet', '--etiket', input.tag]
  },
  {
    name: 'heal_service_profile',
    group: 'heal_service',
    action: 'profile',
    description: 'The profile of the last recording again, optionally for one endpoint. Costs nothing; no test run.',
    properties: { endpoint: text('Part of the address, for example "/accounts".') },
    command: input => ['servis.mjs', '--profil', ...(input.endpoint ? ['--uc', input.endpoint] : [])]
  },
  {
    name: 'heal_service_ask',
    group: 'heal_service',
    action: 'ask',
    description: 'Asks the LOCAL model a question about the recorded service answers. The local model reads the full values; you get its conclusion with hidden values cut out. Ask one concrete question at a time ("in which records is the button field false, and what do they have in common?") and ask follow-ups. Its answer is an interpretation: confirm it in the code or with the user before writing a rule. Works only when the user turned it on.',
    properties: { question: text('The question, in Turkish or English.'), endpoint: text('Part of the address, to limit the data to one endpoint.') },
    required: ['question'],
    command: input => ['servis.mjs', '--sor', input.question, ...(input.endpoint ? ['--uc', input.endpoint] : [])]
  },
  {
    name: 'heal_code_status',
    group: 'heal_code',
    action: 'status',
    description: 'Where the BFF and BE code comes from (a local folder, or the kit\'s own copy fetched from the repository) and how old the copy is. With refresh it fetches the newest state now. When the code comes from a repository it is OUTSIDE your workspace: read it with heal_code_read and search it with heal_code_search, not with your own file tools.',
    properties: { refresh: text('"evet" to fetch the newest state of the repositories now.') },
    command: input => ['kod.mjs', ...(input.refresh ? ['--guncelle'] : ['--durum'])]
  },
  {
    name: 'heal_code_read',
    group: 'heal_code',
    action: 'read',
    description: 'Reads lines of one BFF or BE file with line numbers. Use it to verify a rule at its source (the file:line that heal_rules_draft and heal_layer_map show) when the code is not in your workspace. At most 400 lines per call.',
    properties: { layer: text('"bff" or "be".'), file: text('Path relative to the layer root, as shown by heal_layer_map and heal_rules_draft.'), lines: text('Range, for example "40-120". Default: from line 1.') },
    required: ['layer', 'file'],
    command: input => ['kod.mjs', '--oku', '--katman', input.layer, '--dosya', input.file, ...(input.lines ? ['--satir', String(input.lines)] : [])]
  },
  {
    name: 'heal_code_search',
    group: 'heal_code',
    action: 'search',
    description: 'Finds where a plain text occurs in the BFF or BE code (file:line, at most 60 hits). Use it for calls the map could not match: search the last parts of the address, a client name, an error code.',
    properties: { layer: text('"bff" or "be".'), text: text('Plain text, at least 3 characters. Not a pattern.') },
    required: ['layer', 'text'],
    command: input => ['kod.mjs', '--ara', input.text, '--katman', input.layer]
  },
  {
    name: 'heal_rules_draft',
    group: 'heal_rules',
    action: 'draft',
    description: 'Draft business rules of a page, read from the code by the LOCAL model. The kit follows each service call of the page through UI, BFF and BE (the same map as heal_layer_map), gives the code of each chain to the local model and returns the rules it found, each with layer, condition, result and source (file:line). Rules whose source is not a line the model was shown are dropped. Call this FIRST when extracting rules; then verify every draft rule by opening its source line, and look yourself for what it missed (calls with no server match, contradictions between layers). It can take minutes on a large page; use endpoint to do one call at a time. Needs the local model address.',
    properties: { entry: text('Page file, relative to the UI root, for example "src/pages/Products/index.tsx".'), endpoint: text('Part of a service address, to draft the rules of that call only.'), refresh: text('"true" to make a new draft instead of returning the one made in the last 3 hours.') },
    required: ['entry'],
    command: input => ['kural.mjs', '--entry', input.entry, ...(input.endpoint ? ['--uc', input.endpoint] : []), ...(String(input.refresh) === 'true' ? ['--taze'] : [])]
  },
  {
    name: 'heal_db_profile',
    group: 'heal_db',
    action: 'profile',
    description: 'Column profile of ONE table from its first rows: for each column the values it takes (codes, numbers, date range, how often empty). Rows are not returned and personal data columns (names, phone, e-mail, IBAN, address, id and card numbers) are hidden. Use it after heal_db_schema to learn which values a status or type column really holds before writing an insert. It is a sample, not the whole table. Optional filter: one column equals one value. Off until the user switches it on in the panel; if it says so, tell the user and continue with heal_db_schema.',
    properties: {
      source: text('Name of a data source (db.sources).'),
      table: text('One table name.'),
      column: text('Optional filter column. Needs value.'),
      value: text('Optional filter value: rows where column equals this.'),
      rows: text('How many rows to sample, at most 500. Default 200.')
    },
    required: ['source', 'table'],
    command: input => ['db.mjs', '--profil', '--kaynak', input.source, '--tablo', input.table, ...(input.column && input.value !== undefined ? ['--kolon', input.column, '--deger', String(input.value)] : []), ...(input.rows ? ['--satir', String(input.rows)] : [])]
  },
  {
    name: 'heal_db_ask',
    group: 'heal_db',
    action: 'ask',
    description: 'Asks the LOCAL model a question about sample rows of ONE table. The local model reads the rows; you get its conclusion with personal values cut out. Use it to learn what a record in a given state looks like ("which columns are filled together when STATUS is B?", "what distinguishes rows with TYPE 301?") so that the insert a scenario writes is realistic. Ask for conditions, not for a specific existing record to reuse: tests insert their own rows or look a row up by condition at run time. One concrete question at a time. You cannot send SQL; narrow the sample with column and value.',
    properties: {
      question: text('The question, in Turkish or English.'),
      source: text('Name of a data source (db.sources).'),
      table: text('One table name.'),
      column: text('Optional filter column. Needs value.'),
      value: text('Optional filter value: rows where column equals this.')
    },
    required: ['question', 'source', 'table'],
    command: input => ['db.mjs', '--sor', input.question, '--kaynak', input.source, '--tablo', input.table, ...(input.column && input.value !== undefined ? ['--kolon', input.column, '--deger', String(input.value)] : [])]
  },
  {
    name: 'heal_page_profile',
    group: 'heal_page',
    action: 'profile',
    description: 'What the page looked like while the scenario ran: the different screens the run went through, each as an outline of its elements (test ids in brackets, controls with their state, texts and values; shadow roots included; personal data cut out). Comes from the same run as heal_service_record, so call that first. Use it to pick real locators and to see what a state looks like on screen (which button is disabled, which message appears) instead of guessing from the code. screen shows one screen in full.',
    properties: { screen: text('Number of one screen, to see it in full.') },
    command: input => ['sayfa.mjs', '--profil', ...(input.screen ? ['--ekran', String(input.screen)] : [])]
  },
  {
    name: 'heal_page_ask',
    group: 'heal_page',
    action: 'ask',
    description: 'Asks the LOCAL model a question about the recorded screens. The local model reads the full outlines; you get its conclusion with personal values cut out. Ask one concrete question at a time ("on which screen is the submit button disabled and what else differs there?").',
    properties: { question: text('The question, in Turkish or English.'), screen: text('Number of one screen, to limit the question to it.') },
    required: ['question'],
    command: input => ['sayfa.mjs', '--sor', input.question, ...(input.screen ? ['--ekran', String(input.screen)] : [])]
  },
  {
    name: 'heal_layer_map',
    group: 'heal_code',
    action: 'map',
    description: 'For business rules: follows a page\'s service calls from the UI code to the BFF endpoint and on to the BE endpoint, and lists for each endpoint where validations, permission checks, thrown errors and SQL are (file and line). Pattern based; what it cannot match it says so and you search by hand.',
    properties: { entry: text('Page file, relative to the UI root, for example "src/pages/Products/index.tsx".') },
    required: ['entry'],
    command: input => ['uc-haritasi.mjs', '--entry', input.entry]
  },
  {
    name: 'heal_data_recipes',
    group: 'heal_db',
    action: 'recipes',
    description: 'Named test data methods that already exist in the test sources (methods using TestData.find, findOne or insert). Call this before writing a new query or insert.',
    properties: {},
    command: () => ['db.mjs', '--tarifler']
  },
  {
    name: 'heal_db_leftovers',
    group: 'heal_db',
    action: 'leftovers',
    description: 'Rows that tests inserted and did not remove (count per table, no values), from the ledger TestData keeps. With clean=true the remembered DELETE statements are run. Ask the user before cleaning.',
    properties: { clean: { type: 'boolean', description: 'Remove the leftover rows. Default false: only count them.' } },
    command: input => ['db.mjs', '--artik', ...(input.clean ? ['--temizle'] : [])]
  },
  {
    name: 'heal_setup_check',
    group: 'heal_setup',
    action: 'check',
    description: 'One list of everything the kit needs, each item tried for real: Java, Maven, browser, the Java helpers in the test project, whether the local model answers, whether the BFF and BE repositories can be reached, whether each data source connects. Under every missing item it says which panel field to fill. Changes nothing. Use this first when something does not work.',
    properties: {},
    command: () => ['kontrol.mjs']
  },
  {
    name: 'heal_rules_coverage',
    group: 'heal_rules',
    action: 'coverage',
    description: 'Rule coverage of a page: for every rule of is-kurallari/<page>.md whether a scenario exists (its name starts with the rule number, "K03 ...", or it carries @K03), its last result, which rules nobody tests, and which rules rest on code that changed since the table was made. Call it after writing scenarios and at the end of the flow; show the output to the user. With run=true the page\'s scenarios are run first. With seal=true the current code becomes the basis (only after the user confirmed the changed rules are still right).',
    properties: { page: text('Page name, as in is-kurallari/<page>.md.'), run: { type: 'boolean', description: 'Run the scenarios tagged @<page> first.' }, seal: { type: 'boolean', description: 'Take the source lines as they are now as the basis of the rules.' } },
    required: ['page'],
    command: input => ['kapsam.mjs', '--sayfa', input.page, ...(input.run ? ['--kos'] : []), ...(input.seal ? ['--muhurle'] : [])]
  },
  {
    name: 'heal_rules_review',
    group: 'heal_rules',
    action: 'review',
    description: 'Checks whether each scenario really tests its rule: the LOCAL model reads the rule next to the scenario and the code of its steps and says SINIYOR, ZAYIF or SINAMIYOR with the reason and what to add. Scenarios without a Then step, with an undefined step or with a Then that asserts nothing are flagged without the model. Call it after writing the scenarios of a page and fix the ZAYIF and SINAMIYOR ones before running.',
    properties: { page: text('Page name, as in is-kurallari/<page>.md.'), rule: text('One rule number such as "K03". Omit for all.') },
    required: ['page'],
    command: input => ['denetle.mjs', '--sayfa', input.page, ...(input.rule ? ['--kural', input.rule] : [])]
  },
  {
    name: 'heal_why_failed',
    description: 'Why a scenario failed: runs it once more with recording on and sorts the failure into test code, environment, data, service error, locator, assertion or flaky. Prints the error, the service calls that failed and, when allowed, what the LOCAL model reads in the service answers and on the screen about this error. Call it for every failure that is not a missing locator, before changing an expectation.',
    properties: { scenario: text('Part of the scenario name, for example "K03". Omit for the scenario that failed last.') },
    command: input => ['neden.mjs', ...(input.scenario ? ['--senaryo', input.scenario] : [])]
  },
  {
    name: 'heal_note',
    description: 'Add a short note to the journal: a decision, something the user said about the environment, or a step that was done by hand. Notes appear in the status report. No source code, hosts or personal data.',
    properties: { text: text('The note, one or two sentences.') },
    required: ['text'],
    command: input => ['rapor.mjs', '--not', input.text]
  }
];

// The tools the assistant sees. Related tools are one tool with an "action": a short list is chosen from more reliably.
const GROUPS = {
  heal_setup: 'Checks of this machine and project. Start with action "check" when anything does not work.',
  heal_testids: 'Test ids in the React source of a page: find what is missing, insert the approved ones, verify they reached the DOM.',
  heal_report: 'What the flow did so far: status report, the detailed log of a run, what was learned about UI components.',
  heal_db: 'The test database for business tests, read-only and never as rows: checklist, named sources, connection, table structure, column values, the local model\'s reading of sample rows, existing data methods, leftover rows.',
  heal_service: 'What the services answered while a scenario ran: record a run, read the profile of the answers, ask the local model about them.',
  heal_page: 'What the screen looked like while a scenario ran (recorded by heal_service action "record"): outline of each screen, or a question to the local model.',
  heal_code: 'The UI, BFF and BE code behind a page: where it comes from, the chain of a page\'s service calls through the layers, reading and searching BFF/BE files that are outside the workspace.',
  heal_rules: 'The business rules of a page: draft them from the code with the local model, see which rules have a passing scenario, check that scenarios really test their rules.'
};
const refer = text => text.replace(/heal_[a-z_]+/g, name => {
  const other = TOOLS.find(candidate => candidate.name === name);
  return other?.group ? `${other.group} (action "${other.action}")` : name;
});

function listed() {
  const out = [];
  const done = new Set();
  for (const tool of TOOLS) {
    if (!tool.group) {
      out.push({ name: tool.name, description: refer(tool.description), inputSchema: { type: 'object', properties: tool.properties, required: tool.required ?? [] } });
      continue;
    }
    if (done.has(tool.group)) continue;
    done.add(tool.group);
    const members = TOOLS.filter(candidate => candidate.group === tool.group);
    const properties = { action: { type: 'string', enum: members.map(member => member.action), description: 'What to do; see the tool description.' } };
    for (const member of members) for (const [key, value] of Object.entries(member.properties)) if (!properties[key]) properties[key] = value;
    const lines = members.map(member => `- "${member.action}"${(member.required ?? []).length ? ` (needs ${member.required.join(', ')})` : ''}: ${refer(member.description)}`);
    out.push({ name: tool.group, description: `${GROUPS[tool.group]}\nActions:\n${lines.join('\n')}`, inputSchema: { type: 'object', properties, required: ['action'] } });
  }
  return out;
}

function runScript(args) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(testsRoot, 'tools', args[0]), ...args.slice(1)], { cwd: testsRoot });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    child.on('error', error => resolve({ code: 1, output: error.message }));
    child.on('close', code => resolve({ code, output: output.trim() }));
  });
}

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

async function handle(message) {
  const { id, method, params } = message;
  if (id === undefined) return; // notification: nothing to answer

  if (method === 'initialize') {
    journal({ tool: 'mcp', call: 'baglandi', code: 0, ms: 0, detail: String(params?.clientInfo?.name ?? '').slice(0, 40) });
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion ?? '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'heal', version: KIT_VERSION },
        instructions: 'Tools for writing and healing Selenide + Cucumber UI tests for React pages in a micro UI shell. Follow the steps in .github/prompts/sayfa-testi-yaz.prompt.md. Never read or print heal.env.'
      }
    });
  } else if (method === 'ping') {
    send({ jsonrpc: '2.0', id, result: {} });
  } else if (method === 'tools/list') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        tools: listed()
      }
    });
  } else if (method === 'tools/call') {
    const input = params?.arguments ?? {};
    // A grouped tool is called with its action; the names from before the grouping still work.
    const group = GROUPS[params?.name];
    const tool = group ? TOOLS.find(candidate => candidate.group === params.name && candidate.action === input.action)
      : TOOLS.find(candidate => candidate.name === params?.name);
    if (group && !tool) {
      send({ jsonrpc: '2.0', id, error: { code: -32602, message: `${params.name} needs "action", one of: ${TOOLS.filter(candidate => candidate.group === params.name).map(candidate => candidate.action).join(', ')}` } });
      return;
    }
    const missing = (tool?.required ?? []).filter(name => input[name] === undefined || input[name] === '');
    if (!tool || missing.length > 0) {
      send({ jsonrpc: '2.0', id, error: { code: -32602, message: tool ? `Missing arguments: ${missing.join(', ')}` : `Unknown tool: ${params?.name}` } });
      return;
    }
    const started = Date.now();
    const { code, output } = await runScript(tool.command(input).map(String));
    if (!['heal_report', 'heal_log', 'heal_note', 'heal_components'].includes(tool.name)) {
      journal({ tool: 'mcp', call: tool.name.replace(/^heal_/, ''), code, ms: Date.now() - started });
    }
    send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: output || '(no output)' }], isError: code !== 0 } });
  } else {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

readline.createInterface({ input: process.stdin }).on('line', line => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  handle(message).catch(error => {
    process.stderr.write(`${error.stack ?? error}\n`);
    if (message.id !== undefined) send({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: String(error.message ?? error) } });
  });
});
