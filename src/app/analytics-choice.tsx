import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { isPublicAnalyticsPage } from '../shared/lib/analytics';
import { COOKIE_CONSENT_EVENT, cookieChoice, saveCookieChoice } from '../shared/lib/cookie-consent';
import './analytics-choice.css';

export function AnalyticsChoice() {
  const { pathname } = useLocation();
  const [unanswered, setUnanswered] = useState(false);
  useEffect(() => {
    const update = () => setUnanswered(cookieChoice() === null);
    update();
    window.addEventListener(COOKIE_CONSENT_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  if (!unanswered || !isPublicAnalyticsPage(window.location.hostname, pathname) ||
    /^\/legal\/cookies\/?$/.test(pathname)) return null;

  return (
    <aside className="analytics-choice" aria-label="Настройки аналитики">
      <p>Разрешить аналитику, чтобы улучшать сайт? <Link to="/legal/cookies/">Настроить</Link></p>
      <div>
        <button type="button" onClick={() => saveCookieChoice('necessary')}>Без аналитики</button>
        <button type="button" onClick={() => saveCookieChoice('all')}>Разрешить</button>
      </div>
    </aside>
  );
}
