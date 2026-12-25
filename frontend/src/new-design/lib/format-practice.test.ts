import { describe, expect, it } from 'vitest';
import { civilDateLabel, learnerDateTime } from './format';

describe('Персональная подготовка: календарная дата и абсолютный момент', () => {
  it('не смещает серверную дату, в том числе через границу года', () => {
    expect(civilDateLabel('2029-01-02')).toMatch(/2 января 2029/);
    expect(civilDateLabel('2028-02-29')).toMatch(/29 февраля 2028/);
    expect(civilDateLabel('2029-02-29')).toBeNull();
    expect(civilDateLabel('2029-01-02T03:05:00Z')).toBeNull();
    expect(civilDateLabel(null)).toBeNull();
  });
  it('отображает абсолютный момент в сохраненном часовом поясе', () => {
    const timestamp = '2029-01-02T03:05:00Z';
    expect(learnerDateTime(timestamp, 'Asia/Tokyo')).toMatch(/2 янв.*12:05/);
    expect(learnerDateTime(timestamp, 'America/Los_Angeles')).toMatch(/1 янв.*19:05/);
    expect(learnerDateTime(timestamp, 'invalid')).toMatch(/2 янв.*06:05/);
    expect(learnerDateTime('invalid', 'Asia/Tokyo')).toBeNull();
  });
});
