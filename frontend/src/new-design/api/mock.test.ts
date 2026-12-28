import { describe, expect, it } from 'vitest';
import { createMockApi } from './mock';
import { defineScenarios } from './scenarios';

describe('мок', () => {
  defineScenarios('правила мока (их же обязан повторить сервер)', () => ({ api: createMockApi(() => Promise.resolve()), verifyToken: async () => '123456', resetToken: async () => 'token' }));
});

it('имитирует задержку ответа отдельно от данных и возвращает независимую копию', async () => {
  const delays: number[] = [];
  const api = createMockApi(async ms => { delays.push(ms); });
  const first = await api.getTutor('ekaterina-morozova');
  const original = first.name;
  first.name = 'Изменено только в полученном ответе';
  expect((await api.getTutor('ekaterina-morozova')).name).toBe(original);
  expect(delays).toEqual([220, 220]);
});
