import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const src = resolve(root, 'frontend/src');
const problems = [];
for (const name of ['src', 'public', 'lib', 'index.html']) {
  if (
    existsSync(resolve(root, name)) &&
    (name === 'index.html' || readdirSync(resolve(root, name)).length)
  )
    problems.push('Unexpected browser tree at repository root: ' + name);
}

const publicData = new Set([
  'backend/tutors/catalog_subjects.json',
  'backend/learning/fixtures/study_examples.json',
]);
const portable = (path) => path.split(sep).join('/');
const rank = { shared: 0, entities: 1, features: 2 };
for (const file of readdirSync(src, { recursive: true })) {
  if (!/\.[cm]?[jt]sx?$/.test(file) || /\.test\.[jt]sx?$/.test(file)) continue;
  const from = portable(file);
  const [layer, slice] = from.split('/');
  const path = resolve(src, file);
  const imports = ts.preProcessFile(
    readFileSync(path, 'utf8'),
    true,
    true,
  ).importedFiles;
  for (const { fileName } of imports) {
    if (!/^(?:\.|@\/|\/)/.test(fileName)) continue;
    const target = fileName.startsWith('@/')
      ? resolve(src, fileName.slice(2))
      : fileName.startsWith('/')
        ? resolve(src, '..', fileName.slice(1))
        : resolve(dirname(path), fileName);
    const to = portable(relative(src, target));
    const [destination, group, ...internal] = to.split('/');
    const reject = (why) => problems.push(from + ' → ' + fileName + ': ' + why);
    if (destination === '..') {
      if (
        from !== 'shared/config/public-data.ts' ||
        !publicData.has(portable(relative(root, target)))
      )
        reject(
          'outside frontend/src; use API or an explicitly approved public fixture',
        );
    } else if (destination === 'app' && layer !== 'app') {
      reject('app assembles modules, not the reverse');
    } else if (
      Object.hasOwn(rank, layer) &&
      layer !== destination &&
      !(rank[destination] < rank[layer])
    ) {
      reject('lower layers cannot depend on screens or higher layers');
    } else if (destination === 'entities' || destination === 'features') {
      if (layer === destination && slice !== group)
        reject('sibling slices are independent');
      if (layer !== destination && internal.length)
        reject('use the public entry of the slice');
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log(
    'Frontend: single browser tree, lower layers and public data boundary OK',
  );
}
