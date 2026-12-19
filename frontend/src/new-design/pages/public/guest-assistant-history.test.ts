import { describe, expect, it } from 'vitest';
import { EMPTY_GUEST_HISTORY, guestContext, guestTitle, normalGuestAnswer, readGuestHistory } from './guest-assistant-history';

describe('Гостевая история ИИ-помощника', () => {
  it('восстанавливает только корректные локальные записи и не принимает произвольные URL', () => {
    expect(readGuestHistory('{')).toEqual(EMPTY_GUEST_HISTORY);
    const valid = { id: 't1', question: 'Текст?', answer: { source: 'demo', text: 'Ответ', subjectCatalogUrl: 'https://example.invalid' } };
    const state = readGuestHistory(JSON.stringify({
      activeId: 'chat',
      threads: [{ id: 'chat', title: 'Восстановленный заголовок', updatedAt: 1, turns: [null, valid, valid, { id: 't2', question: 'Ещё?', answer: null }] }],
    }));
    expect(state.activeId).toBe('chat');
    expect(state.threads[0].title).toBe('Восстановленный заголовок');
    expect(state.threads[0].turns).toHaveLength(2);
    expect(state.threads[0].turns[0].answer?.subjectCatalogUrl).toBeNull();
    expect(normalGuestAnswer({ source: 'gigachat', text: ' ', subjectCatalogUrl: null })).toBeNull();
  });

  it('в контексте для модели нет новых вопросов, незавершённых пар и ответов демо-режима', () => {
    const turns = [1, 2, 3, 4, 5, 6].map(n => ({
      id: String(n), question: 'Вопрос ' + n,
      answer: n === 5 ? null : { text: 'A'.repeat(1600), source: n === 4 ? 'demo' as const : 'gigachat' as const, subjectCatalogUrl: null },
    }));
    const history = guestContext(turns);
    expect(history.filter(m => m.role === 'user').map(m => m.text)).toEqual(['Вопрос 2', 'Вопрос 3', 'Вопрос 6']);
    expect(history.map(m => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    expect(history[1].text).toHaveLength(1500);
    expect(guestTitle('Слово  с   переносом\nстроки')).toBe('Слово с переносом строки');
  });
});
