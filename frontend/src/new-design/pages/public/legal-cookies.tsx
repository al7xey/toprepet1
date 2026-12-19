import { useEffect, useState } from 'react';
import { COOKIE_CONSENT_EVENT, cookieChoice, saveCookieChoice, type CookieChoice } from '../../../shared/lib/cookie-consent';
import { Icon } from '../../ui';

/** Переключатель аналитики на странице о cookies. */
export function CookieChoiceControls() {
  const [choice, setChoice] = useState<CookieChoice | null>(null);
  useEffect(() => {
    const update = () => setChoice(cookieChoice());
    update();
    window.addEventListener(COOKIE_CONSENT_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  const enabled = choice === 'all';
  return (
    <div className="p-cookie-choices">
      <fieldset className="p-cookie-actions">
        <legend className="trk-sr">Настройки аналитики</legend>
        <button type="button" className={enabled ? 'btn btn-primary' : 'btn btn-line'} aria-pressed={enabled} onClick={() => saveCookieChoice('all')}>Включить аналитику</button>
        <button type="button" className={choice === 'necessary' ? 'btn btn-primary' : 'btn btn-line'} aria-pressed={choice === 'necessary'} onClick={() => saveCookieChoice('necessary')}>Отключить аналитику</button>
      </fieldset>
      <output className="trk-cookie-result muted sm" aria-live="polite">
        <Icon name={enabled ? 'check' : 'lock'} />
        {enabled ? 'Аналитика включена.' : choice === 'necessary' ? 'Аналитика отключена.' : 'Аналитика отключена, выбор ещё не сохранён.'}
      </output>
    </div>
  );
}
