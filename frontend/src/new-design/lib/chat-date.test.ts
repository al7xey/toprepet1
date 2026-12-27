import {describe,expect,it} from 'vitest';
import {chatClock,chatDate,chatDayKey,chatDayTitle,chatFullTime,chatRowTime} from './chat-date';
describe('chat civil time',()=>{
 const now=new Date('2026-12-27T00:30:00Z');
 it('groups messages by the selected timezone, not the browser clock',()=>{
  const message='2026-12-26T22:30:00Z';
  expect(chatDayKey(message,'Europe/Moscow')).toBe('2026-12-27');
  expect(chatDayTitle(message,'Europe/Moscow',now)).toBe('Сегодня');
  expect(chatRowTime(message,'Europe/Moscow',now)).toBe('01:30');
  expect(chatDayKey(message,'America/New_York')).toBe('2026-12-26');
  expect(chatClock(message,'America/New_York')).toBe('17:30');
 });
 it('handles yesterday across year and DST boundaries, includes old year',()=>{
  expect(chatDayTitle('2025-12-31T12:00:00Z','Europe/Moscow',new Date('2026-01-01T10:00:00Z'))).toBe('Вчера');
  expect(chatDayTitle('2026-03-07T21:00:00-05:00','America/New_York',new Date('2026-03-08T23:00:00-04:00'))).toBe('Вчера');
  expect(chatDate('2020-07-12T12:00:00Z','Europe/Moscow',now)).toContain('2020');
 });
 it('handles invalid metadata without invalid-date text or thrown formatting',()=>{
  expect(chatFullTime('unknown','Invalid/Zone')).toBe('Дата неизвестна');
  expect(chatClock('unknown')).toBe('—');
  expect(chatDayTitle('2026-12-26T22:30:00Z','Invalid/Zone',now)).not.toBe('Дата неизвестна');
 });
});
