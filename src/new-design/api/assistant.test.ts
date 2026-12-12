import { SIGNUP_TERMS_VERSION } from '../lib/signup-terms';
import { beforeEach, describe, expect, it } from 'vitest';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k), clear: () => storage.clear() }, configurable: true });
Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });

async function freshApi() {
  storage.clear();
  const { vi } = await import('vitest');
  vi.resetModules();
  return (await import('./mock')).createMockApi();
}

describe('помощник в моке', () => {
  beforeEach(() => storage.clear());

  it('уточняет задачу, подбирает реальные анкеты и честно называет источник', async () => {
    const api = await freshApi();
    await api.login('olga@mail.ru', 'demo');
    const { thread } = await api.createAssistantThread();
    const first = await api.sendAssistantMessage(thread.id, 'Нужен репетитор по математике для 11 класса, готовимся к ЕГЭ, бюджет до 2000 рублей');
    expect(first.messages[1].tutors).toEqual([]);
    await api.sendAssistantMessage(thread.id, 'Плохо даются задачи с параметром');
    const last = (await api.sendAssistantMessage(thread.id, 'Будни вечером')).messages[1];
    expect(last.source).toBe('rules');
    expect(last.tutors[0].tutor.id).toBe('anna-sokolova');
    expect(last.tutors[0].reasons.length).toBeGreaterThan(0);
    expect(last.draft?.subjects).toEqual(['Математика']);
    expect((await api.listAssistantThreads())[0].matchedCount).toBe(1);
  });

  it('обычный вопрос по заданию не запускает подбор', async () => {
    const api = await freshApi();
    await api.login('olga@mail.ru', 'demo');
    const { thread } = await api.createAssistantThread();
    const reply = (await api.sendAssistantMessage(thread.id, 'Как решить x^2 - 5x + 6 = 0?')).messages[1];
    expect(reply.tutors).toEqual([]);
    expect(reply.draft).toBeNull();
  });

  it('создаёт заявку один раз и только в своём разговоре', async () => {
    const api = await freshApi();
    await api.login('olga@mail.ru', 'demo');
    const { thread } = await api.createAssistantThread();
    await api.sendAssistantMessage(thread.id, 'Подбери репетитора по информатике, 10 класс, ЕГЭ');
    const first = await api.createRequestFromAssistant(thread.id);
    const again = await api.createRequestFromAssistant(thread.id);
    expect(again.id).toBe(first.id);
    await api.logout();
    await api.login('irina.demo@mail.ru', 'demo').catch(() => api.signup({ name: 'Ирина', email: 'irina@mail.ru', password: 'demo12345', role: 'student', termsVersion: SIGNUP_TERMS_VERSION }));
    await expect(api.getAssistantThread(thread.id)).rejects.toThrow();
    expect(await api.listAssistantThreads()).toEqual([]);
  });

  it('план занятия доступен только репетитору и помечен как шаблон', async () => {
    const api = await freshApi();
    await api.login('olga@mail.ru', 'demo');
    await expect(api.draftLessonPlan({ subject: 'Английский язык', topic: 'Past Simple' })).rejects.toThrow();
    await api.logout();
    await api.login('ekaterina@toprepet.ru', 'demo');
    const plan = await api.draftLessonPlan({ subject: 'Английский язык', topic: 'Past Simple' });
    expect(plan.source).toBe('template');
    expect(plan.text).toContain('Past Simple');
  });
});
