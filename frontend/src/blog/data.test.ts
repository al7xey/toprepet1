import { describe, expect, it, vi } from 'vitest';
import { articles, categories, categoryPath, hasPublished, relatedArticles } from './data';

vi.mock('./snapshot.json', () => ({
  default: {
    categories: [
      { id: 'm', slug: 'math', parent_id: null },
      { id: 'a', slug: 'algebra', parent_id: 'm' },
      { id: 'p', slug: 'physics', parent_id: null },
    ],
    articles: [
      { id: '1', status: 'published', category_id: 'a', published_at: '2025-01-01' },
      { id: '2', status: 'draft', category_id: 'p', published_at: '2025-02-01' },
      { id: '3', status: 'published', category_id: 'a', published_at: '2025-03-01' },
    ],
    recommendations: [
      { article_id: '3', recommended_article_id: '3', sort_order: 0 },
      { article_id: '3', recommended_article_id: '2', sort_order: 1 },
    ],
  },
}));

describe('публичная витрина блога', () => {
  it('показывает новые статьи первыми, не рекомендует черновики и текущую статью', () => {
    expect(articles.map(a => a.id)).toEqual(['3', '1']);
    expect(relatedArticles(articles[0]).map(a => a.id)).toEqual(['1']);
  });

  it('сохраняет родителя опубликованной темы и скрывает пустую рубрику', () => {
    expect(categories.filter(hasPublished).map(categoryPath)).toEqual(['/blog/rubrics/math/', '/blog/rubrics/math/algebra/']);
  });
});
