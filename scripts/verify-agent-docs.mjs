import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const required = [
  'VISION.md',
  'ARCHITECTURE.md',
  'DESIGN.md',
  'STATUS.md',
  'PLAN.md',
  'REQUIREMENTS.md',
];

function withoutCode(markdown) {
  return markdown
    .replace(/^[ \t]*\x60{3}[^\n]*\n[\s\S]*?^[ \t]*\x60{3}[ \t]*$/gm, '')
    .replace(/\x60[^\x60\n]*\x60/g, (value) =>
      value.replaceAll('[', '').replaceAll(']', ''),
    );
}

function anchors(markdown) {
  const ids = new Set();
  for (const [, heading] of withoutCode(markdown).matchAll(
    /^#{1,6}\s+(.+)$/gm,
  )) {
    const slug = heading
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '')
      .replace(/\s/g, '-');
    let id = slug;
    for (let n = 1; ids.has(id); n++) id = slug + '-' + n;
    ids.add(id);
  }
  return ids;
}

export async function verifyAgentDocs(root) {
  const doc = await readFile(resolve(root, 'AGENTS.md'), 'utf8');
  const links = [
    ...withoutCode(doc).matchAll(/(?<!!)\[[^\]\n]+\]\(([^)\s]+)\)/g),
  ].map(([, target]) => target);
  const local = [
    ...new Set(
      links.filter((target) => !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)),
    ),
  ];
  const checked = new Set();
  const problems = [];
  for (const target of local) {
    try {
      const [encodedPath, encodedAnchor] = target.split('#', 2);
      const path = resolve(
        root,
        decodeURIComponent(encodedPath || 'AGENTS.md'),
      );
      const within = relative(root, path);
      if (
        isAbsolute(within) ||
        within === '..' ||
        within.startsWith('..' + sep)
      ) {
        throw new Error('points outside the repository');
      }
      const info = await stat(path);
      if (
        encodedAnchor &&
        (!info.isFile() ||
          !anchors(await readFile(path, 'utf8')).has(
            decodeURIComponent(encodedAnchor),
          ))
      ) {
        throw new Error('heading not found');
      }
      checked.add(within.split(sep).join('/'));
    } catch (error) {
      problems.push(
        target +
          ': ' +
          (error.code === 'ENOENT' ? 'file not found' : error.message),
      );
    }
  }
  for (const path of required)
    if (!checked.has(path)) problems.push('Missing a working link to ' + path);
  return problems;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const problems = await verifyAgentDocs(root);
  if (problems.length) {
    for (const problem of problems) console.error('AGENTS.md: ' + problem);
    process.exitCode = 1;
  } else
    console.log('AGENTS.md: repository links and required entry documents OK');
}
