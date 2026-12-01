import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import { Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { SessionProvider } from './api/session';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { publicRoutes } from './routes/public';
import { requestRoutes } from './routes/requests';
import { studentRoutes } from './routes/student';
import { tutorRoutes } from './routes/tutor';
import { tutorProfileRoutes } from './routes/tutorprofile';
import { LoadingList, ToastProvider } from './ui';
import './tr.css';
import './home.css';
import './ui/kit.css';
import { LiquidGlassEffects } from './ui/liquid-glass';
import './ui/liquid-motion.css';
import './ui/motion.css';
import './ui/redesign.css';
import { useRevealOnScroll } from './ui/motion';

const NotFoundPage = lazy(() => import('./pages/public/notfound'));

const scrollPositions = new Map<string, number>();

/**
 * Новая страница открывается сверху. При возврате назад (например, из анкеты в каталог)
 * восстанавливаем место, где пользователь остановился.
 */
function ScrollToTop() {
  const location = useLocation();
  const type = useNavigationType();
  const current = useRef(location.key);
  const lastPath = useRef(location.pathname);
  useRevealOnScroll(location.pathname);
  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const save = () => scrollPositions.set(current.current, window.scrollY);
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, []);
  useLayoutEffect(() => {
    current.current = location.key;
    const saved = scrollPositions.get(location.key);
    const pathChanged = lastPath.current !== location.pathname;
    lastPath.current = location.pathname;
    if (pathChanged && type === 'POP' && saved !== undefined) {
      // список может догружаться: пробуем, пока страница не станет достаточно длинной
      let tries = 0;
      let frame = 0;
      const restore = () => {
        window.scrollTo({ top: saved, behavior: 'instant' });
        if (Math.abs(window.scrollY - saved) > 2 && tries++ < 60) frame = requestAnimationFrame(restore);
      };
      restore();
      return () => cancelAnimationFrame(frame);
    }
    if (pathChanged) window.scrollTo({ top: 0, behavior: 'instant' });
    return undefined;
  }, [location.key, location.pathname, type]);
  return null;
}

export function NewApp() {
  return (
    <SessionProvider>
      <div className="tr">
        <LiquidGlassEffects />
        <ToastProvider>
          <ScrollToTop />
          <Suspense fallback={<div className="trk-route-loading"><LoadingList rows={3} height={88} /></div>}>
            <Routes>
              {publicRoutes}
              {authRoutes}
              {studentRoutes}
              {requestRoutes}
              {tutorRoutes}
              {tutorProfileRoutes}
              {adminRoutes}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ToastProvider>
      </div>
    </SessionProvider>
  );
}
