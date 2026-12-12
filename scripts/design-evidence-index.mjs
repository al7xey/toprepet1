import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const catalogLine = /^- \*\*(TRD-\d{3})\*\*\s+(\S.*)$/gm;
const annotation = /\bTRD-(\d{3}(?:[–-]\d{3})?(?:\/\d{3}(?:[–-]\d{3})?)*)\b/g;
const specName = /\.spec\.[cm]?[jt]sx?$/;

// An annotation is a pointer for reviewers, not an assertion that the rule
// passed. Never infer rule coverage from a route smoke test or a code comment.
export function designEvidenceIndex(catalog, specs) {
  const criteria = new Map(
    [...catalog.matchAll(catalogLine)].map(([, id, text]) => [id, { id, text, pointers: [] }]),
  );
  const invalid = [];
  for (const [file, input] of Object.entries(specs).sort(([a], [b]) => a.localeCompare(b))) {
    for (const [i, line] of input.split(/\r?\n/).entries()) {
      if (!/\btest(?:\.describe)?\s*\(\s*['"\x60]/.test(line)) continue;
      const ids = new Set();
      for (const [, block] of line.matchAll(annotation)) {
        for (const item of block.split('/')) {
          const [start, end = start] = item.split(/[–-]/).map(Number);
          if (start > end || end - start > 20) {
            invalid.push({ file, line: i + 1, annotation: item });
            continue;
          }
          for (let number = start; number <= end; number++) ids.add('TRD-' + String(number).padStart(3, '0'));
        }
      }
      for (const id of ids) {
        const rule = criteria.get(id);
        if (!rule) invalid.push({ file, line: i + 1, annotation: id });
        else rule.pointers.push({ file, line: i + 1 });
      }
    }
  }
  return { criteria: [...criteria.values()], invalid };
}

async function specFiles(directory, prefix = 'e2e/') {
  const rows = await readdir(directory, { withFileTypes: true });
  const result = {};
  for (const row of rows) {
    if (row.isDirectory()) Object.assign(result, await specFiles(new URL(row.name + '/', directory), prefix + row.name + '/'));
    else if (row.isFile() && specName.test(row.name)) result[prefix + row.name] = await readFile(new URL(row.name, directory), 'utf8');
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL('../', import.meta.url);
  const design = await readFile(new URL('DESIGN.md', root), 'utf8');
  const index = designEvidenceIndex(design, await specFiles(new URL('e2e/', root)));
  if (process.argv.includes('--json')) console.log(JSON.stringify(index, null, 2));
  else {
    const linked = index.criteria.filter(rule => rule.pointers.length).length;
    console.log(`Design index: ${index.criteria.length} rules; ${linked} with explicit test pointers; ${index.criteria.length - linked} without explicit pointers.`);
    console.log('A pointer is not acceptance. Unannotated tests and manual evidence are separate.');
    for (const issue of index.invalid) console.error(`${issue.file}:${issue.line}: invalid rule notation ${issue.annotation}`);
  }
  process.exitCode = Number(index.invalid.length > 0);
}
