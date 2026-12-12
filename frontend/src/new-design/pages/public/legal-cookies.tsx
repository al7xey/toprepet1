import { useEffect, useState } from 'react';
import { COOKIE_CONSENT_EVENT, cookieChoice, saveCookieChoice, type CookieChoice } from '../../../shared/lib/cookie-consent';
import { Button, Icon } from '../../ui';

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
    <div className="g10">
      <div className="trk-actions">
        <Button variant={enabled ? 'primary' : 'line'} onClick={() => saveCookieChoice('all')}>Включить аналитику</Button>
        <Button variant={choice === 'necessary' ? 'primary' : 'line'} onClick={() => saveCookieChoice('necessary')}>Отключить аналитику</Button>
      </div>
      <output className="trk-cookie-result muted sm" aria-live="polite"><Icon key={choice ?? 'initial'} name={enabled ? 'check' : 'lock'} />{enabled ? 'Аналитика включена.' : 'Аналитика отключена.'}</output>
    </div>
  );
}
