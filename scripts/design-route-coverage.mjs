import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Each dynamic route gets a concrete, non-personal demo URL. A missing fixture
// is recorded as a limited state, not as evidence of a complete page.
const examples = {
  '/checkout/:id': '/checkout/no-demo-order?product=plus',
  '/teachers/:id': '/teachers/ekaterina-morozova/',
  '/teacher/:id': '/teacher/ekaterina-morozova',
  '/direction/:id': '/direction/math',
  '/learn/:subject/:topic': '/learn/math/percent/',
  '/blog/rubrics/*': '/blog/rubrics/ege/',
  '/blog/articles/:slug': '/blog/articles/no-demo-article/',
  '/legal/:document': '/legal/terms/',
  '/me/requests/:id': '/me/requests/r-1',
  '/book/:id': '/book/ekaterina-morozova',
  '/book/:id/done': '/book/ekaterina-morozova/done?lesson=l-1',
  '/me/lessons/:id': '/me/lessons/l-1',
  '/me/lessons/:id/review': '/me/lessons/l-4/review',
  '/me/lessons/:id/problem': '/me/lessons/l-7/problem',
  '/me/disputes/:id': '/me/disputes/no-demo-dispute',
  '/me/chats/:id': '/me/chats/c-1',
  '/me/chats/new': '/me/chats/new?tutor=ekaterina-morozova',
  '/tutor/lessons/:id': '/tutor/lessons/l-1',
  '/tutor/requests/:id': '/tutor/requests/r-2',
  '/tutor/requests/:id?': '/tutor/requests',
  '/tutor/chats/:id': '/tutor/chats/c-1',
  '/tutor/disputes/:id': '/tutor/disputes/no-demo-dispute',
  '/blog/admin/*': '/blog/admin/missing-design-test',
  '*': '/missing-design-test',
};

const groupRole = { student: 'student', tutor: 'tutor', tutorprofile: 'tutor', admin: 'admin' };
const demoRole = (group, route) => groupRole[group] ?? (
  route.startsWith('/checkout') || route === '/account/subscription' || route === '/onboarding' || (group === 'requests' && route !== '/me/requests/new') ? 'student' : 'guest'
);

export async function designRouteCoverage() {
  const routes = new URL('../frontend/src/new-design/routes/', import.meta.url);
  const files = (await readdir(routes)).filter((name) => name.endsWith('.tsx')).sort();
  const sources = await Promise.all(files.map(async (file) => [
    file.replace(/\.tsx$/, ''), await readFile(new URL(file, routes), 'utf8'),
  ]));
  sources.push(['blog-cms', await readFile(new URL('../frontend/src/app/app.tsx', import.meta.url), 'utf8')]);
  sources.push(['fallback', await readFile(new URL('../frontend/src/new-design/router.tsx', import.meta.url), 'utf8')]);
  const all = sources.flatMap(([group, code]) => [...code.matchAll(/<Route\s+path="([^"]+)"/g)].map(([, sourceTemplate]) => {
    // The blog management shell handles only /blog/admin/*; its catch-all
    // is not the independent public 404.
    const template = group === 'blog-cms' && sourceTemplate === '*' ? '/blog/admin/*' : sourceTemplate;
    const example = examples[template] ?? template;
    if (/:(\w+)|\*/.test(example)) throw new Error(`У шаблона ${template} нет безопасного демо-адреса`);
    return {
      group, template, example, role: demoRole(group, template),
      limitation: group === 'blog-cms' && !['/blog/admin/login', '/blog/admin/*'].includes(template)
        ? 'До формы доступа; нет CMS-аккаунта'
        : template === '/checkout/:id'
          ? 'Только отсутствие заказа; не создает покупку'
        : template === '/me/favorites'
          ? 'В исходном демо список пуст; сохранение проверяет e2e/favorite-tutors.spec.ts'
        : template === '/blog/articles/:slug'
          ? 'Только отсутствие статьи; в демо нет опубликованной статьи'
          : template.includes('/disputes/:id') ? 'Только состояние без записи спора' : null,
    };
  }));
  if (new Set(all.map(({ template }) => template)).size !== all.length) throw new Error('В карте есть повтор шаблона');
  return all;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await designRouteCoverage();
  console.log(process.argv.includes('--json') ? JSON.stringify(result, null, 2) : `Маршруты дизайна: ${result.length}; с явным ограничением демо: ${result.filter((entry) => entry.limitation).length}`);
}
