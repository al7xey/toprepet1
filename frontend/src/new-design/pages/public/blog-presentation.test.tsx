import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import BlogPage from './blog';

vi.mock('../../layout/layouts', () => ({ PublicLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock('../../../blog/snapshot.json', () => ({
  default: {
    categories: [{ id: 'm', name: 'Математика', slug: 'math', parent_id: null, description: 'Темы', sort_order: 0 }],
    articles: [{
      id: 'demo', title: 'Как решать пропорции', slug: 'ratio', excerpt: 'Тестовый пример',
      content_html: '<pre>2 * 3 = 6</pre>', category_id: 'm', status: 'published',
      author_name: 'Тест', published_at: '2026-01-19T10:00:00Z', updated_at: '2026-01-19T10:00:00Z',
    }],
    recommendations: [],
  },
}));

describe('Публичная редакционная страница', () => {
  it('использует общий заголовок перед рубриками и не дублирует текст заголовка в цепочке статьи', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/blog/articles/ratio/']}>
        <Routes><Route path="/blog/articles/:slug/" element={<BlogPage page="article" />} /></Routes>
      </MemoryRouter>,
    );
    expect(html).toMatch(/<article[^>]+><header class="trk-pagehead"><div class="trk-pagehead-row">/);
    const crumbs = html.match(/<nav[^>]+trk-blog-crumbs[^>]*>.*?<\/nav>/)?.[0];
    expect(crumbs).toContain('Математика');
    expect(crumbs).not.toContain('Как решать пропорции');
    expect(html).toContain('Текст статьи');
  });

  it('не сдвигает заголовок рубрики навигационной цепочкой', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/blog/rubrics/math/']}>
        <Routes><Route path="/blog/rubrics/*" element={<BlogPage page="rubric" />} /></Routes>
      </MemoryRouter>,
    );
    expect(html.indexOf('<h1')).toBeLessThan(html.indexOf('trk-blog-crumbs'));
    expect(html).toContain('aria-current="page">Математика');
    expect(html).toContain('class="trk-blog-card"');
  });
});
