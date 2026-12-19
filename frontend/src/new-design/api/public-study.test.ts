import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './contract';
import { createPublicStudy, practicePath, resultRevision } from './public-study';
import { searchStudy } from '../lib/search-study';
import type { StudyTopic } from './study';

const item: StudyTopic = { title: 'Объём файла', subject: 'Информатика', subjectKey: 'cs', slug: 'size',
  body: 'Биты и байты.', author: null, authorId: null, related: [],
  quiz: [{ prompt: 'Сколько бит в байте?', options: ['4', '8', '16'], correct: 1, explanation: '8 бит.' }] };
function setup() {
  const local = vi.fn(async () => [item]);
  const remote = { list: vi.fn(async () => [item]), topic: vi.fn(async () => ({ ...item, quizRevision: 'current' })) };
  return { local, remote, api: createPublicStudy(remote, local) };
}
describe('public test bank', () => {
  it('searches by topic and subject, combining words, capitalization and ё/е', () => {
    expect(searchStudy([item], '', 'ФАЙЛА  объем инф')).toEqual([item]);
    expect(searchStudy([item], 'Математика', 'объем')).toEqual([]);
  });
  it('keeps canonical live entries and uses separate links for built-in exercises', async () => {
    const { remote, api } = setup();
    expect((await api.list()).map(practicePath)).toEqual(['/learn/cs/size']);
    remote.list.mockResolvedValue([]);
    expect((await api.list()).map(practicePath)).toEqual(['/learn/cs/size?practice=library']);
    const local = await api.topic('cs', 'size', true);
    expect(local.included).toBe(true);
    expect(remote.topic).not.toHaveBeenCalled();
    expect(await resultRevision(local)).toBe('cd11afe059fe76e794755e62d915c6a6ac1b1179d909853286e6f10b0e236af4');
    expect(await resultRevision(await api.topic('cs', 'size'))).toBe('current');
    expect(await resultRevision({ ...local, quiz: [{ ...item.quiz[0], correct: 0 }] })).not.toBe(await resultRevision(local));
  });
  it.each([new ApiError('Not found', 404), new SyntaxError('HTML shell instead of JSON')])(
    'serves separate bundled entries when the static host has no collection endpoint', async error => {
      const { remote, api } = setup();
      remote.list.mockRejectedValue(error);
      expect((await api.list()).map(practicePath)).toEqual(['/learn/cs/size?practice=library']);
      remote.topic.mockRejectedValue(new ApiError('Not found', 404));
      await expect(api.topic('cs', 'size')).rejects.toMatchObject({ status: 404 });
    },
  );
  it.each([401, 403, 404, 429])('never substitutes on authoritative HTTP %i', async status => {
    const { remote, local, api } = setup();
    remote.topic.mockRejectedValue(new ApiError('Недоступно', status));
    await expect(api.topic('cs', 'size')).rejects.toMatchObject({ status });
    expect(local).not.toHaveBeenCalled();
  });
  it('falls back after disconnection and gateway failure but lets unknown live works retry', async () => {
    const { remote, api } = setup();
    remote.list.mockRejectedValue(new TypeError('Connection refused'));
    remote.topic.mockRejectedValue(new ApiError('Unavailable', 503));
    expect((await api.list()).map(practicePath)).toEqual(['/learn/cs/size?practice=library']);
    expect((await api.topic('cs', 'size')).included).toBe(true);
    await expect(api.topic('cs', 'custom')).rejects.toMatchObject({ status: 503 });

  });
});
