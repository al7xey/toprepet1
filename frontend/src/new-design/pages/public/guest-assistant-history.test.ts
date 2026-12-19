import { describe, expect, it } from 'vitest';
import { EMPTY_GUEST_HISTORY, GUEST_MAX_LENGTH, guestContext, guestTitle, limitGuestHistory, normalGuestAnswer, readGuestHistory, type GuestThread, type GuestTurn } from './guest-assistant-history';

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

describe('Лимиты и восстановление гостевой истории', () => {
  const turn = (index: number, answerText = 'Ответ'): GuestTurn => ({
    id: 'turn-' + index,
    question: 'Вопрос ' + index,
    answer: { source: 'gigachat', text: answerText, subjectCatalogUrl: null },
  });
  const thread = (index: number, turns = [turn(index)]): GuestThread => ({
    id: 'chat-' + index, title: 'Диалог ' + index, updatedAt: index, turns,
  });

  it('сохраняет последние 20 диалогов по времени обновления, а не по порядку массива', () => {
    const threads = Array.from({ length: 25 }, (_, i) => thread(i));
    const saved = limitGuestHistory({ threads, activeId: 'chat-17' });
    expect(saved.threads.map((item) => item.updatedAt)).toEqual(
      Array.from({ length: 20 }, (_, i) => 24 - i),
    );
    expect(saved.activeId).toBe('chat-17');
    expect(threads[0]?.id).toBe('chat-0');
  });

  it('оставляет только недавние 24 реплики, не меняя исходные данные в памяти', () => {
    const turns = Array.from({ length: 30 }, (_, i) => turn(i));
    const current = thread(1, turns);
    const saved = limitGuestHistory({ threads: [current], activeId: current.id });
    expect(saved.threads[0]?.turns.map((item) => item.id)).toEqual(
      Array.from({ length: 24 }, (_, i) => 'turn-' + (i + 6)),
    );
    expect(current.turns).toHaveLength(30);
  });

  it('при переполнении бюджета удаляет старые диалоги и сбрасывает недоступный активный чат', () => {
    const turns = Array.from({ length: 24 }, (_, i) => turn(i, 'А'.repeat(12_000)));
    const history = { threads: [thread(1, turns), thread(3, turns), thread(2, turns)], activeId: 'chat-1' };
    const limited = limitGuestHistory(history);
    expect(limited.threads.map((item) => item.id)).toEqual(['chat-3', 'chat-2']);
    expect(limited.activeId).toBeNull();
    expect(readGuestHistory(JSON.stringify(limited))).toEqual(limited);
  });

  it('восстанавливает завершённые ответы и только последний вопрос, который ещё ждёт ответа', () => {
    const pending = (index: number): GuestTurn => ({ ...turn(index), answer: null });
    const data = { activeId: 'chat-1', threads: [thread(1, [turn(1), pending(2), turn(3), pending(4)])] };
    const restored = readGuestHistory(JSON.stringify(data));
    expect(restored.activeId).toBe('chat-1');
    expect(restored.threads[0]?.turns).toEqual([turn(1), turn(3), pending(4)]);
  });

  it('ограничивает восстановленный вопрос и ответ, не удаляя ссылку на выбранный предмет', () => {
    const catalogUrl = '/teachers?' + new URLSearchParams({ subject: 'Математика' });
    const data = thread(1, [{
      id: 'turn-1', question: 'Я'.repeat(GUEST_MAX_LENGTH + 80),
      answer: { source: 'gigachat', text: 'А'.repeat(12_080), subjectCatalogUrl: catalogUrl },
    }]);
    const restored = readGuestHistory(JSON.stringify({ activeId: data.id, threads: [data] }));
    const last = restored.threads[0]?.turns[0];
    expect(last?.question).toHaveLength(GUEST_MAX_LENGTH);
    expect(last?.answer?.text).toHaveLength(12_000);
    expect(last?.answer?.subjectCatalogUrl).toBe(catalogUrl);
  });

  it('отбрасывает слишком большой локальный снимок, оставляя возможность начать новый диалог', () => {
    const history = JSON.stringify({ activeId: 'chat-1', threads: [thread(1, [turn(1, 'А'.repeat(700_000))])] });
    expect(readGuestHistory(history)).toEqual(EMPTY_GUEST_HISTORY);
    const next = { activeId: 'chat-2', threads: [thread(2)] };
    expect(readGuestHistory(JSON.stringify(next))).toEqual(next);
  });
});
