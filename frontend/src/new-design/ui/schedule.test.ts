import { describe, expect, it } from 'vitest';
import { hourOptions, nextWindow } from './schedule';

describe('nextWindow', () => {
  it('uses the whole hour left after a fractional end, without changing the saved interval', () => {
    const saved = [{ from: '17:30', to: '21:30' }];
    expect(nextWindow(saved)).toEqual({ from: '22:00', to: '23:00' });
    expect(saved).toEqual([{ from: '17:30', to: '21:30' }]);
    expect(hourOptions('17:30')).toContain('17:30');
    expect(hourOptions('24:00')).toContain('24:00');
  });

  it('fits a gap between unsorted shifts, including one ending at midnight', () => {
    expect(
      nextWindow([
        { from: '16:30', to: '24:00' },
        { from: '04:30', to: '14:45' },
      ]),
    ).toEqual({ from: '15:00', to: '16:00' });
    expect(nextWindow([{ from: '17:30', to: '24:00' }])).toEqual({
      from: '15:00',
      to: '17:00',
    });
  });

  it('does not create a slot outside the grid or inside a fractional remainder', () => {
    expect(nextWindow([{ from: '05:30', to: '22:30' }])).toBeNull();
    expect(
      nextWindow([
        { from: '05:00', to: '16:30' },
        { from: '17:30', to: '23:00' },
      ]),
    ).toBeNull();
  });
});
