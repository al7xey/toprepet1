import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from './brand-mark';
import { Button } from './kit';
import './route-status.css';

function watchConnection(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

// Part of the entry bundle: a failed lazy import cannot take the recovery UI with it.
export function RouteFailure({onRetry}: {onRetry: () => void}) {
  const online = useSyncExternalStore(watchConnection, () => navigator.onLine !== false, () => true);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  return <div className="tr tr-route-shell">
    <main id="main" className="tr-route-result tr-route-screen" aria-labelledby="tr-route-title">
      <div className="tr-route-card">
        <Link className="logo tr-route-brand" to="/" aria-label="TopRepet, главная"><BrandMark className="logo-mark" size={30}/>toprepet</Link>
        <h1 id="tr-route-title" ref={title} tabIndex={-1}>{online ? 'Страница не загрузилась' : 'Нет подключения'}</h1>
        {!online && <p>Подключитесь к интернету, чтобы повторить.</p>}
        <Button disabled={!online} onClick={onRetry}>Повторить</Button>
      </div>
    </main>
  </div>;
}

export function RouteLoading() {
  const status = <main id="main" tabIndex={-1} className="tr-route-result tr-route-screen" aria-busy="true">
    <output aria-label="Загрузка страницы" className="tr-route-wait">Загрузка страницы…</output>
  </main>;
  return <div className="tr tr-route-shell">{status}</div>;
}
