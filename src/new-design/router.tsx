import { lazy, Suspense, useEffect, useLayoutEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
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
import './ui/surfaces.css';
import './ui/liquid-motion.css';
import './ui/motion.css';
import './ui/redesign.css';
import './ui/desktop.css';
import { useRevealOnScroll } from './ui/motion';

const NotFoundPage = lazy(() => import('./pages/public/notfound'));

/** Reset the document at mount and on page changes, without jumping on filter edits. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useRevealOnScroll(pathname);
  useEffect(() => {
    const resetOnRestore = (event: PageTransitionEvent) => {
      if (event.persisted) window.scrollTo({ top: 0, behavior: 'instant' });
    };
    window.addEventListener('pageshow', resetOnRestore);
    return () => window.removeEventListener('pageshow', resetOnRestore);
  }, []);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo({ top: 0, behavior: 'instant' });
    return () => { root.style.scrollBehavior = previous; };
  }, [pathname]);
  return null;
}

export function NewApp() {
  return (
    <SessionProvider>
      <div className="tr">
        <ToastProvider>
          <Suspense fallback={<div className="trk-route-loading"><LoadingList rows={3} height={88} /></div>}>
            <ScrollToTop />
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
