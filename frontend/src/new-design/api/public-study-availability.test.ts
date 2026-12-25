import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './contract';
import { createPublicStudy, practicePath } from './public-study';
import type { StudyTopic } from './study';

const bundled: StudyTopic = {
  subject: 'Информатика', subjectKey: 'cs', slug: 'size', title: 'Объём файла',
  body: '', author: null, authorId: null, related: [], quiz: [],
};
const authored = { subject: 'Информатика', subjectKey: 'cs', slug: 'synthetic', title: 'Авторская тема' };

function setup() {
  const remote = { list: vi.fn(async () => [authored]), topic: vi.fn(async () => bundled) };
  return { remote, api: createPublicStudy(remote, async () => [bundled]) };
}

describe('public test library availability', () => {
  it.each([
    new TypeError('Connection refused'),
    new DOMException('Timed out', 'TimeoutError'),
    ...[500, 502, 503, 504].map(status => new ApiError('Unavailable', status)),
  ])('marks the fallback as partial and clears it after recovery: %s', async error => {
    const { remote, api } = setup();
    remote.list.mockRejectedValueOnce(error);
    const failed = await api.listWithAvailability();
    expect(failed.incomplete).toBe(true);
    expect(failed.topics.map(practicePath)).toEqual(['/learn/cs/size?practice=library']);
    const recovered = await api.listWithAvailability();
    expect(recovered.incomplete).toBe(false);
    expect(recovered.topics.map(practicePath)).toEqual(['/learn/cs/synthetic', '/learn/cs/size?practice=library']);
  });

  it.each([new ApiError('Not found', 404), new SyntaxError('HTML shell')])(
    'does not show an outage on an intentional static host: %s', async error => {
      const { remote, api } = setup();
      remote.list.mockRejectedValue(error);
      const result = await api.listWithAvailability();
      expect(result.incomplete).toBe(false);
      expect(result.topics.map(practicePath)).toEqual(['/learn/cs/size?practice=library']);
    },
  );

  it.each([401, 403, 429])('preserves authoritative collection error %i', async status => {
    const { remote, api } = setup();
    remote.list.mockRejectedValue(new ApiError('Denied', status));
    await expect(api.listWithAvailability()).rejects.toMatchObject({ status });
  });
});
