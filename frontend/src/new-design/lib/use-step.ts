import { useCallback } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

/**
 * Шаг мастера хранится в адресе (?step=2): кнопка «Назад» браузера возвращает на предыдущий шаг,
 * а не уводит со всей анкеты, и обновление страницы не сбрасывает на первый шаг.
 */
export function useStep(total: number, max = total): [number, (next: number, replace?: boolean) => void] {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const raw = Number(params.get('step'));
  const step = Number.isInteger(raw) && raw >= 1 ? Math.min(raw, max) : 1;
  const setStep = useCallback((next: number, replace = false) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      if (next <= 1) copy.delete('step'); else copy.set('step', String(Math.min(next, total)));
      return copy;
    }, { replace, state });
  }, [setParams, state, total]);
  return [step, setStep];
}
