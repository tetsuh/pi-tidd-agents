'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');

function repoPath(...parts) {
  return path.join(repoRoot, ...parts);
}

function readText(relativePath) {
  return fs.readFileSync(repoPath(relativePath), 'utf8');
}

// CL-D103 (#215): every contract record is its own file under `contract/`, and CONTRACT.md is the preamble followed by
// the record index. The contract is the preamble followed by every listed record file in index order, one blank line
// apart: the text CONTRACT.md held before the move.
// A Windows checkout may carry CRLF line ends; the assembly keeps the line end CONTRACT.md has, as reading the one file did.
function contractIndex() {
  const index = readText('CONTRACT.md'), eol = index.includes('\r\n') ? '\r\n' : '\n', at = index.indexOf(`${eol}## Record index${eol}`);
  if (at === -1) throw new Error('CONTRACT.md carries no record index');
  return { preamble: index.slice(0, at), eol, files: [...index.slice(at).matchAll(/^- \[(contract\/[A-Za-z0-9._-]+\.md)\]\(\1\) — /gm)].map((m) => m[1]) };
}
function readContract() {
  const { preamble, eol, files } = contractIndex();
  return `${preamble}${eol}${files.map((file) => readText(file)).join(eol)}`;
}
// Every file that carries the contract, for a check that reads files one by one: CONTRACT.md, then each record file.
function contractFiles() { return ['CONTRACT.md', ...contractIndex().files]; }

function exists(relativePath) {
  return fs.existsSync(repoPath(relativePath));
}
// JSON.parse accepts duplicate object keys by keeping only the last value. The
// manifest is contract input, so scan its raw syntax first and reject duplicate
// keys before parsing can hide an undocumented mutation.
function assertUniqueJsonKeys(source) {
  assert.equal(typeof source, 'string', 'manifest source must be text');
  let index = 0;

  const fail = (message) => assert.fail(`invalid manifest JSON: ${message} at byte ${index}`);
  const whitespace = () => {
    while (/\s/.test(source[index] || '')) index += 1;
  };
  const string = () => {
    if (source[index] !== '"') fail('expected string');
    const start = index;
    index += 1;
    while (index < source.length) {
      const char = source[index++];
      if (char === '"') return JSON.parse(source.slice(start, index));
      if (char === '\\') {
        if (index >= source.length) fail('unterminated escape');
        index += 1;
      } else if (char < ' ') {
        fail('unescaped control character');
      }
    }
    fail('unterminated string');
  };
  const value = () => {
    whitespace();
    if (source[index] === '{') return object();
    if (source[index] === '[') return array();
    if (source[index] === '"') return string();
    const start = index;
    while (index < source.length && !/[\s,}\]]/.test(source[index])) index += 1;
    const token = source.slice(start, index);
    if (!token || !['true', 'false', 'null'].includes(token)) {
      try {
        JSON.parse(token);
      } catch {
        fail(`invalid value ${JSON.stringify(token)}`);
      }
    }
    return token;
  };
  const array = () => {
    index += 1;
    whitespace();
    if (source[index] === ']') {
      index += 1;
      return;
    }
    while (true) {
      value();
      whitespace();
      if (source[index] === ']') {
        index += 1;
        return;
      }
      if (source[index++] !== ',') fail('expected comma or closing array bracket');
    }
  };
  const object = () => {
    index += 1;
    const keys = new Set();
    whitespace();
    if (source[index] === '}') {
      index += 1;
      return;
    }
    while (true) {
      whitespace();
      const key = string();
      if (keys.has(key)) assert.fail(`duplicate JSON object key: ${key}`);
      keys.add(key);
      whitespace();
      if (source[index++] !== ':') fail('expected colon after object key');
      value();
      whitespace();
      if (source[index] === '}') {
        index += 1;
        return;
      }
      if (source[index++] !== ',') fail('expected comma or closing object brace');
    }
  };

  value();
  whitespace();
  assert.equal(index, source.length, 'manifest JSON has trailing data');
}

// The clause pins (CL-D105): each indexed record's clause file beside it, in index order. Read in one place (#238);
// `read` lets a test put an overlay in front of every source.
function manifestSources(has = exists) {
  return contractIndex().files.map((file) => file.replace(/\.md$/, '.clauses.json')).filter((file) => has(file));
}
function readManifest(read = readText) {
  const clauses = [], from = new Map();
  for (const source of manifestSources()) {
    const text = read(source);
    assertUniqueJsonKeys(text);
    const value = JSON.parse(text);
    const ok = value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1 && Array.isArray(value.clauses) && value.clauses.length > 0;
    assert.ok(ok, `${source} must hold exactly {"clauses": [...]}, with at least one clause`);
    for (const clause of value.clauses) {
      assert.ok(!from.has(clause.id), from.get(clause.id) === source ? `${clause.id} is listed twice in ${source}` : `${clause.id} is in two sources: ${from.get(clause.id)} and ${source}`);
      from.set(clause.id, source);
      clauses.push(clause);
    }
  }
  return { clauses };
}

// readJson refuses every clause file (its device and inode), however its path is spelled, aliased or linked; readManifest is the helper that parses them (#238, CL-D105).
function readJson(relativePath) {
  if (manifestSources().some((source) => sameFile(relativePath, source))) throw new Error(`read the clause manifest through readManifest(), not readJson(${JSON.stringify(relativePath)})`);
  return JSON.parse(readText(relativePath));
}
function sameFile(a, b) {
  try { const [x, y] = [a, b].map((p) => fs.statSync(repoPath(p), { bigint: true })); return x.dev === y.dev && x.ino === y.ino; } catch { return false; }
}

/**
 * Parses the small YAML subset used by agent, skill, and prompt frontmatter:
 * flat `key: value` pairs, optionally quoted. Returns null when the file has
 * no frontmatter block.
 */
function parseFrontmatter(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return null;
  const end = normalized.indexOf('\n---', 3);
  if (end === -1) return null;

  const block = normalized.slice(4, end);
  const fields = {};
  for (const line of block.split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const separator = line.indexOf(':');
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length > 1) ||
      (value.startsWith("'") && value.endsWith("'") && value.length > 1)
    ) {
      value = value.slice(1, -1);
    }
    fields[key] = value;
  }
  return fields;
}

function lineCount(text) {
  return text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length;
}

// The measured authority set. The CL-D24/CL-D34/CL-D36 byte ceiling and the Issue #58
// duplication guard must measure exactly the same files, so both import this one list. #249 deleted the four PR mode
// references (CL-D119).
const AUTHORITY_FILES = [
  'skills/closed-loop-issue/SKILL.md',
  'skills/closed-loop-pr/SKILL.md',
  'skills/closed-loop-shared/references/gate-contract.md',
  'skills/closed-loop-shared/references/records.md',
];

/**
 * Returns the lines from `heading` up to the next heading of the same or shallower depth,
 * or null when the heading is absent. Shared by every contract test that scopes an
 * assertion to one section.
 */
function sectionOf(text, heading) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return null;
  const depth = heading.match(/^#+/)[0].length;
  let end = start + 1;
  while (end < lines.length) {
    const match = lines[end].match(/^(#+)\s/);
    if (match && match[1].length <= depth) break;
    end += 1;
  }
  return lines.slice(start, end).join('\n');
}

/**
 * Parses the frozen SCHEMAS table out of helpers/cli.js source. `cli.js` runs its own main on
 * require and blocks on stdin, so the operation surface is read from source, and reading the
 * shipped table rather than a second copy keeps every caller bound to the real CLI.
 * Returns { operation: [requiredField, ...] }.
 */
function cliSchemas() {
  const source = readText('skills/closed-loop-pr/helpers/cli.js');
  const table = source.match(/const SCHEMAS = Object\.freeze\(\{([\s\S]*?)\n\}\);/);
  if (!table) throw new Error('could not locate the SCHEMAS table in helpers/cli.js');
  const schemas = {};
  for (const [, operation, required] of table[1].matchAll(/^\s*([a-z][a-z0-9_]*):\s*\{\s*required:\s*\[([^\]]*)\]/gm)) {
    schemas[operation] = (required.match(/'([^']+)'/g) || []).map((field) => field.slice(1, -1));
  }
  if (Object.keys(schemas).length === 0) throw new Error('parsed no operations from the CLI schema table');
  return schemas;
}

// Helper source read through the parser Node itself bundles, so strings, templates, regular expressions, comments,
// and division are told apart by the grammar rather than guessed from characters (CL-D72). The character tokenizer
// this replaces misread a slash after a postfix operator, `await`, or `yield` as a regular expression and blanked
// the code behind it (ADV-124-SPAWN-SCANNER-ALIAS-BYPASS, reopened). The parser runs in a child process started with
// --expose-internals, the one way to reach Node's bundled acorn without a dependency; a source that does not parse
// is reported, never skipped. Facts are cached by source text, so a mutated model reparses only the file it changed.
const PARSE_FACTS_SCRIPT = String.raw`
const acorn = require('internal/deps/acorn/acorn/dist/acorn');
const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const PRIMS = new Set(['run', 'runSync', 'execFile', 'execFileSync']);
const DYNAMIC = new Set(['eval', 'Function', 'constructor', 'global', 'globalThis']);
const BINDINGS = new Set(['binding', '_linkedBinding', 'dlopen', 'execve']);
const LOADERS = new Set(['getBuiltinModule', 'mainModule']);
const GIT_ARG_CALLEES = new Set(['git', 'gitRaw', 'gitText', 'gitBytes', 'gitBuffer', 'collect', 'gitArgs', 'gitPathBytes', 'stableGitPaths']);
// A name written as a string or a template without substitutions is the same name.
const literalName = (node) => node && node.type === 'Literal' && typeof node.value === 'string' ? node.value
  : node && node.type === 'TemplateLiteral' && node.expressions.length === 0 ? node.quasis[0].value.cooked : null;
function visit(node, ancestors, fn) {
  if (!node || typeof node.type !== 'string') return;
  fn(node, ancestors);
  ancestors.push(node);
  for (const key of Object.keys(node)) {
    if (key === 'start' || key === 'end') continue;
    const value = node[key];
    if (Array.isArray(value)) { for (const item of value) if (item && typeof item.type === 'string') visit(item, ancestors, fn); }
    else if (value && typeof value.type === 'string') visit(value, ancestors, fn);
  }
  ancestors.pop();
}
const out = {};
for (const [id, source] of Object.entries(input)) {
  let ast;
  try { ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true, allowReturnOutsideFunction: true }); }
  catch (error) { out[id] = { parseError: error.message }; continue; }
  const text = (node) => source.slice(node.start, node.end).trim().replace(/\s+/g, ' ');
  const requireOf = (node) => node && node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require'
    && node.arguments.length === 1 && node.arguments[0].type === 'Literal' ? node.arguments[0].value : null;
  const facts = { calls: [], transportCalls: [], references: [], dynamic: [], processUses: [], loaders: [], childLiterals: 0, childImportNames: null, namedLiterals: [], requireUses: [], gitArgLists: [] };
  const NAMED = new Set([...PRIMS, ...DYNAMIC, ...LOADERS]);
  visit(ast, [], (node, ancestors) => {
    const parent = ancestors[ancestors.length - 1], grand = ancestors[ancestors.length - 2], great = ancestors[ancestors.length - 3];
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier') {
      if (PRIMS.has(node.callee.name)) facts.calls.push({ callee: node.callee.name, args: node.arguments.map(text) });
      if (node.callee.name === 'transport' || node.callee.name === 'defaultTransport') facts.transportCalls.push(node.arguments.map(text));
      if (GIT_ARG_CALLEES.has(node.callee.name) || (PRIMS.has(node.callee.name) && literalName(node.arguments[0]) === 'git')) {
        const list = node.arguments.find((argument) => argument.type === 'ArrayExpression');
        if (list) facts.gitArgLists.push(list.elements.map((element) => literalName(element)));
      }
    }
    if (node.type === 'ImportExpression') facts.dynamic.push('import()');
    if ((node.type === 'Literal' || node.type === 'TemplateLiteral') && NAMED.has(literalName(node))) facts.namedLiterals.push(literalName(node));
    if ((node.type === 'Literal' && typeof node.value === 'string' && node.value.includes('child_process')) || (node.type === 'TemplateElement' && String(node.value.cooked).includes('child_process'))) facts.childLiterals += 1;
    if (node.type === 'VariableDeclarator' && node.id.type === 'ObjectPattern' && requireOf(node.init) === 'node:child_process') facts.childImportNames = node.id.properties.map((property) => property.type === 'Property' && !property.computed && property.shorthand && property.key.type === 'Identifier' ? property.key.name : '?');
    if (node.type === 'RestElement' && parent && parent.type === 'ObjectPattern' && grand && grand.type === 'VariableDeclarator' && grand.id === parent && ['./process', 'node:child_process'].includes(requireOf(grand.init))) facts.references.push({ name: '...', context: 'rest' });
    if (node.type === 'Property' && node.computed && parent && parent.type === 'ObjectPattern' && PRIMS.has(literalName(node.key))) facts.references.push({ name: literalName(node.key), context: 'rename' });
    if (node.type === 'MemberExpression' && node.computed) {
      const name = literalName(node.property);
      if (DYNAMIC.has(name)) facts.dynamic.push(name);
      if (PRIMS.has(name)) facts.references.push({ name, context: 'property' });
      if (LOADERS.has(name)) facts.loaders.push(name);
    }
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && BINDINGS.has(node.callee.computed ? literalName(node.callee.property) : node.callee.property.name)) facts.processUses.push('binding');
    if (node.type !== 'Identifier') return;
    // A property name after a dot, and a key in an object, are names rather than references.
    if (parent && parent.type === 'MemberExpression' && parent.property === node && !parent.computed) {
      if (DYNAMIC.has(node.name)) facts.dynamic.push(node.name);
      if (PRIMS.has(node.name)) facts.references.push({ name: node.name, context: 'property' });
      if (LOADERS.has(node.name)) facts.loaders.push(node.name);
      return;
    }
    if (parent && (parent.type === 'Property' || parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') && parent.key === node && !parent.computed) {
      if (PRIMS.has(node.name) && parent.type === 'Property' && grand && grand.type === 'ObjectPattern' && !parent.shorthand) facts.references.push({ name: node.name, context: 'rename' });
      return;
    }
    if (DYNAMIC.has(node.name)) facts.dynamic.push(node.name);
    if (LOADERS.has(node.name)) facts.loaders.push(node.name);
    if (node.name === 'require' && !(parent && parent.type === 'CallExpression' && parent.callee === node)) facts.requireUses.push(parent ? parent.type : 'none');
    if (node.name === 'process') {
      if (parent && parent.type === 'MemberExpression' && parent.object === node) facts.processUses.push(!parent.computed && !BINDINGS.has(parent.property.name) ? 'member' : 'binding');
      else if (parent && parent.type === 'CallExpression' && parent.arguments.includes(node) && parent.callee.type === 'MemberExpression' && !parent.callee.computed && parent.callee.property.name === 'bind') facts.processUses.push('bind');
      else facts.processUses.push('other');
      return;
    }
    if (!PRIMS.has(node.name)) return;
    let context = 'other';
    if (parent && parent.type === 'CallExpression' && parent.callee === node) context = 'call';
    else if (parent && parent.type === 'FunctionDeclaration' && parent.id === node) context = 'definition';
    else if (parent && parent.type === 'Property' && parent.value === node && parent.shorthand && grand && grand.type === 'ObjectPattern' && great && great.type === 'VariableDeclarator' && great.id === grand && ['./process', 'node:child_process'].includes(requireOf(great.init))) context = 'import';
    else if (parent && parent.type === 'Property' && parent.value === node && parent.shorthand && grand && grand.type === 'ObjectExpression' && great && great.type === 'AssignmentExpression' && great.right === grand
      && great.left.type === 'MemberExpression' && !great.left.computed && great.left.object.type === 'Identifier' && great.left.object.name === 'module' && great.left.property.name === 'exports') context = 'export';
    facts.references.push({ name: node.name, context });
  });
  out[id] = facts;
}
process.stdout.write(JSON.stringify(out));
`;
const parsedFacts = new Map();
function parseFacts(sources) {
  const missing = [...new Set(sources.filter((source) => !parsedFacts.has(source)))];
  if (missing.length > 0) {
    const child = require('node:child_process').spawnSync(process.execPath, ['--expose-internals', '-e', PARSE_FACTS_SCRIPT], { input: JSON.stringify(Object.fromEntries(missing.map((source, index) => [index, source]))), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (child.status !== 0) throw new Error(`Node's bundled parser could not run: ${child.stderr || child.error}`);
    const output = JSON.parse(child.stdout);
    missing.forEach((source, index) => parsedFacts.set(source, output[index]));
  }
  return sources.map((source) => parsedFacts.get(source));
}

// Every executable-spawn call in a helper source, from the syntax tree: each call of `run`, `runSync`, `execFile`,
// or `execFileSync` by name, with its arguments as written and whitespace collapsed (CL-D72,
// CONV-124-SPAWN-SCAN-MULTILINE-GAP). A definition and a comment are not calls; a source that does not parse has none.
function spawnCalls(source) { const facts = parseFacts([source])[0]; return facts.parseError ? [] : facts.calls; }
// Every literal argument list passed to a Git helper or to a direct `run('git', ...)`, from the syntax tree: each element
// is its literal value whatever its quoting, or null when it is not a literal.
function gitArgLists(source) { const facts = parseFacts([source])[0]; return facts.parseError ? [] : facts.gitArgLists; }

// The bound CL-D72 records for the static spawn guard (owner option A), read from the syntax tree: `run`, `runSync`,
// `execFile`, and `execFileSync` appear only as a direct call, as a definition or the export list in process.js, or in a
// destructured import from ./process or node:child_process that lists plain names; a literal name counts as a reference
// wherever it is written, so a computed member or key, or a string argument, naming one is refused, as is a rest element
// gathering an import, and `require` appears only as a direct call;
// the text `child_process`, and any string literal whose value names it, appears only in process.js's one import, for
// execFile and execFileSync; every call of `transport` or `defaultTransport` passes the literal 'gh'; eval, the Function constructor, and
// process bindings are refused as references of any form (`eval`, `Function`, `constructor`, `global`, `globalThis`, and
// `import()` nowhere; `process` only as a member access other than its bindings, or as `bind(process)`; no member named
// `binding`, `_linkedBinding`, `dlopen`, or `execve` is called); and a module loader other than `require`,
// `getBuiltinModule` or `mainModule`, appears nowhere. The guard is a structural check of reviewed source bounded to
// these forms, not a JavaScript evaluator.
const SPAWN_PRIMITIVES = ['run', 'runSync', 'execFile', 'execFileSync'];
function spawnReferenceProblems(file, source) {
  const facts = parseFacts([source])[0];
  if (facts.parseError) return [`helper source does not parse: ${file}: ${facts.parseError}`];
  const problems = [];
  const base = file.split('/').pop();
  for (const { name, context } of facts.references) {
    if (context === 'call' || context === 'import') continue;
    if ((context === 'definition' || context === 'export') && base === 'process.js') continue;
    problems.push(context === 'rename' ? `a destructured import of the spawn modules renames a name: ${file}`
      : context === 'rest' ? `a destructured import of the spawn modules gathers names into a rest element: ${file}`
      : `spawn primitive referenced outside a direct call: ${file}:${name}`);
  }
  // The raw text catches a comment or a plain string; the cooked literal values catch an escaped spelling.
  const childMentions = (source.match(/child_process/g) || []).length;
  const exact = base === 'process.js' && childMentions === 1 && facts.childLiterals === 1 && JSON.stringify(facts.childImportNames) === '["execFile","execFileSync"]';
  if ((childMentions > 0 || facts.childLiterals > 0) && !exact) problems.push(`node:child_process is used outside process.js's execFile and execFileSync import: ${file}`);
  for (const args of facts.transportCalls) if (args[0] !== "'gh'") problems.push(`transport call passes a program other than 'gh': ${file}`);
  if (facts.dynamic.length > 0) problems.push(`dynamic code execution is forbidden: ${file}`);
  if (facts.loaders.length > 0) problems.push(`a module loader outside require is forbidden: ${file}`);
  if (facts.namedLiterals.length > 0) problems.push(`a spawn, dynamic-execution, or loader name written as a string is forbidden: ${file}`);
  if (facts.requireUses.length > 0) problems.push(`require is referenced outside a direct call: ${file}`);
  if (facts.processUses.some((use) => use !== 'member' && use !== 'bind')) problems.push(`process bindings are forbidden: ${file}`);
  return problems;
}
// Parse every source of a model in one child process before the per-file checks read the cache.
function primeSpawnFacts(sources) { parseFacts(sources); }


// A test that needs the checkout copies what Git tracks and nothing else (Issue #175): the reviewed checkout
// also holds pi's runtime roots `.pi/` and `.pi-subagents/`, which review-only must never read, and ignored or
// stray files that are not part of the change. A path filter cannot know which of those exist; the index does.
function copyTrackedCheckout(source, destination) {
  const listed = require('node:child_process').execFileSync('git', ['-C', source, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  // The runtime roots are no-follow as roots, tracked or not (CL-D54), so a path below one is never copied.
  const { RUNTIME_ROOTS } = require('../skills/closed-loop-pr/helpers/operator');
  for (const rel of listed.split('\0').filter(Boolean)) {
    if (RUNTIME_ROOTS.includes(rel.split('/')[0])) continue;
    const from = path.join(source, rel);
    const to = path.join(destination, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { verbatimSymlinks: true });
  }
}


// Issue #197: pi-subagents 0.72+ does not bundle `typebox`; pi supplies it to the extension at runtime. Outside pi the
// receiver's own modules cannot resolve it, so a failed `typebox` resolution from inside the receiver is retried from
// the installed pi package, which is where pi's copy lives. The source is recorded; with neither, the state is named.
const receiverTypeboxSources = new Map();
const PI_PACKAGE = '@earendil-works/pi-coding-agent';
function isPiPackage(at) { try { return JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8')).name === PI_PACKAGE; } catch { return false; } }
// The pi package behind a `pi` on PATH (a symlink into it), or under an npm global root: a wrapper script or a Windows
// npm shim on PATH is not a symlink into the package (ADV-198-PI-EXECUTABLE-WRAPPER).
// npm's own answer comes first: `npm prefix -g` reads its configuration files and environment exactly as the install
// did (CONV-198-NPM-PREFIX-NOT-DISCOVERED); the other entries cover an environment where npm itself cannot run.
function npmPrefixes(env = process.env) {
  let configured;
  try {
    const { spawnSync } = require('node:child_process');
    const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['prefix', '-g'], { encoding: 'utf8', env, shell: process.platform === 'win32', timeout: 30000 });
    if (r.status === 0) configured = r.stdout.trim() || undefined;
  } catch { /* the fallbacks below */ }
  return [...new Set([configured, env.NPM_CONFIG_PREFIX || env.npm_config_prefix, path.dirname(path.dirname(process.execPath)), path.dirname(process.execPath), env.APPDATA && path.join(env.APPDATA, 'npm')].filter(Boolean))];
}
function piPackageRoot(pathEnv, prefixes) {
  for (const dir of String(pathEnv).split(path.delimiter).filter(Boolean)) {
    let real;
    try { real = fs.realpathSync(path.join(dir, 'pi')); } catch { continue; }
    for (let at = path.dirname(real); at !== path.dirname(at); at = path.dirname(at)) if (isPiPackage(at)) return at;
  }
  // npm is asked only when PATH did not answer: the spawn costs time, and a hanging npm must not slow a found pi.
  for (const prefix of typeof prefixes === 'function' ? prefixes() : prefixes) {
    for (const at of [path.join(prefix, 'lib', 'node_modules', PI_PACKAGE), path.join(prefix, 'node_modules', PI_PACKAGE)]) if (isPiPackage(at)) return at;
  }
  return null;
}
// `PI_TIDD_NO_PI_TYPEBOX` turns the fallback off, so a fixture can still present a receiver that cannot be driven. An
// answer is cached per receiver and option set. The hook covers ES module imports, which is how the receiver loads
// typebox; Node's CommonJS resolver does not honour a changed parent, so a CommonJS `require` is not redirected.
// One wrong value for each field the gate and writer launch builders emit (#287): the receiver's flat schema must refuse
// each on its own, so a field that loses its type there fails a test. A key a builder starts emitting needs a row here.
const RECEIVER_WRONG = Object.freeze({ agent: 42, task: 42, cwd: 42, context: 'bogus', async: 'yes', outputMode: 'nope', acceptance: 'bogus', timeoutMs: '3600000', checkpointBeforeDeadlineMs: -5 });

// What a receiver's tool path does to a built launch (#287): it runs on a copy, and what it returns and the copy
// afterwards are both compared with a snapshot taken before, so a change made in place is seen as well as one made on a
// new object (ADV-288-TOOL-PATH-SELF-COMPARISON).
// The builders put some fields inside `options` (#351), and the receiver moves them to the top level: `flatLaunch` is
// the request that must come out, so a value lost or changed on the way is seen.
const flatLaunch = ({ options, ...fields }) => ({ ...fields, ...options });
async function toolPathChanges(lower, request) {
  const { isDeepStrictEqual } = require('node:util');
  const before = structuredClone(request), input = structuredClone(request), passed = await lower(input);
  return { passed, unchanged: isDeepStrictEqual(passed, flatLaunch(before)) && isDeepStrictEqual(input, before) };
}

// The `subagent` tool of an installed pi-subagents (#351): the parameter schema a call is checked against, and `lower`,
// which returns the request its executor receives or throws the refusal. From 0.91.0 the receiver's own registration
// is run against a stand-in for Pi, with an executor that keeps the request instead of starting an agent.
async function receiverLaunchTool(receiver, load) {
  const { flattenSubagentToolOptions: flatten } = await load('src/extension/subagent-options.js');
  if (!fs.existsSync(path.join(receiver, 'src/extension/core-tools.js'))) {
    return { schema: (await load('src/extension/schemas.js')).SubagentParams, lower: async (request) => flatten(request) };
  }
  const { coreFronts } = await load('src/extension/core-tools.js'), { registerFronts } = await load('src/extension/typed-tools.js');
  const tools = new Map(), done = { content: [{ type: 'text', text: '' }], details: {} };
  let received;
  registerFronts({ on() {}, registerTool: (tool) => tools.set(tool.name, tool) }, coreFronts({}), { flatten, run: async (id, request) => { received = request; return done; } });
  const tool = tools.get('subagent');
  return { schema: tool?.parameters, lower: async (request) => {
    received = undefined;
    const result = await tool.execute('launch', tool.prepareArguments ? tool.prepareArguments(request) : request, undefined, undefined, {});
    if (received === undefined) throw new Error(result.content.map((part) => part.text).join(' '));
    return received;
  } };
}

function receiverTypebox(receiver, options = {}) {
  const off = Boolean(process.env.PI_TIDD_NO_PI_TYPEBOX);
  const pathEnv = options.pathEnv ?? (off ? '' : process.env.PATH);
  const prefixes = options.prefixes ?? (off ? [] : () => npmPrefixes());
  // `npm run test:compat` names the Pi it verified (CL-D21): that one or none, never another Pi on PATH, and never a copy
  // npm merely hoisted beside a receiver that does not depend on typebox. A caller's own options and the off switch come first.
  const verified = !off && options.pathEnv === undefined && options.prefixes === undefined ? process.env.TIDD_COMPAT_PI_ROOT : undefined;
  const key = JSON.stringify([receiver, pathEnv, typeof prefixes === 'function' ? 'npm' : prefixes, verified]);
  if (receiverTypeboxSources.has(key)) return receiverTypeboxSources.get(key);
  const { createRequire, registerHooks } = require('node:module');
  const { pathToFileURL } = require('node:url');
  let source, canonical;
  try { canonical = fs.realpathSync(receiver); } catch (error) { source = { from: null, problem: `cannot resolve its own typebox: the receiver is not readable (${error.code})` }; }
  if (!source) {
    const dependsOnTypebox = () => { try { return Boolean(JSON.parse(fs.readFileSync(path.join(receiver, 'package.json'), 'utf8')).dependencies?.typebox); } catch { return false; } };
    const piOnly = Boolean(verified) && !dependsOnTypebox();
    const findPi = () => verified ? (isPiPackage(verified) ? verified : null) : piPackageRoot(pathEnv, prefixes);
    // Node reports a module's real directory as its parent, so both the given and the canonical receiver count
    // (ADV-198-SYMLINK-RECEIVER-TYPEBOX). A retry that fails too rethrows the receiver's own error.
    const inside = [...new Set([receiver, canonical])].map((dir) => pathToFileURL(dir + path.sep).href);
    const fromPi = (names, pi, only) => registerHooks({ resolve(specifier, context, next) {
      if (!names.test(specifier) || !inside.some((prefix) => String(context.parentURL || '').startsWith(prefix))) return next(specifier, context);
      const parent = () => { const root = pi(); return root && { ...context, parentURL: pathToFileURL(path.join(root, 'package.json')).href }; };
      if (only) return next(specifier, parent() || context);
      try { return next(specifier, context); } catch (error) {
        const retry = parent();
        if (!retry) throw error;
        try { return next(specifier, retry); } catch { throw error; }
      }
    } });
    // From 0.91.0 the receiver imports packages only Pi supplies (#351), wherever its TypeBox comes from.
    fromPi(/^@earendil-works\/pi-[a-z-]+(?:\/|$)/, findPi, Boolean(verified));
    try { if (piOnly) throw new Error('typebox comes from the verified pi'); createRequire(path.join(receiver, 'package.json')).resolve('typebox'); source = { from: 'receiver', root: receiver }; } catch {
      const pi = findPi();
      let resolvable = false;
      if (pi) try { createRequire(path.join(pi, 'package.json')).resolve('typebox'); resolvable = true; } catch { /* named below */ }
      if (!resolvable) source = { from: null, problem: 'cannot resolve its own typebox: neither the receiver nor an installed pi package carries it' };
      else {
        fromPi(/^typebox(?:\/|$)/, () => pi, piOnly);
        source = { from: 'pi', root: pi };
      }
    }
  }
  receiverTypeboxSources.set(key, source);
  return source;
}

// CL-D120 (#190): version 2's Issue correlation beside a fixture's pull-request one: every field an Issue has, none it
// lacks, bound by `issueSpec`. An Issue finding or confirmation is the pull-request one rebound the same way.
const ISSUE_SPEC = 'e'.repeat(64);
function issueCorrelationOf({ repository, number, gate, invocation, contractInput, snapshotFingerprint }, over = {}) {
  return { repository, number, lifecycle: 'open', gate, invocation, contractInput, snapshotFingerprint, issueSpec: ISSUE_SPEC, ...over };
}
function issueBound(record, issueSpec = ISSUE_SPEC) {
  const { headOid: _omit, ...rest } = record;
  return { ...rest, issueSpec };
}

module.exports = {
  ISSUE_SPEC, issueCorrelationOf, issueBound, copyTrackedCheckout, repoRoot, repoPath, readText, readContract, contractIndex, contractFiles, assertUniqueJsonKeys, manifestSources, readManifest, readJson, exists, parseFrontmatter, lineCount, AUTHORITY_FILES, sectionOf, cliSchemas, spawnCalls, gitArgLists, spawnReferenceProblems, primeSpawnFacts, SPAWN_PRIMITIVES, receiverTypebox, RECEIVER_WRONG, toolPathChanges, flatLaunch, receiverLaunchTool };
