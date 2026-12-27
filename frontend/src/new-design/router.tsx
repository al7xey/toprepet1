import { lazy, Suspense, useEffect, useLayoutEffect } from 'react';
import { Route, Routes, useHref, useLocation } from 'react-router-dom';
import { FavoritesProvider } from './lib/favorites';
import './ui/favorites.css';
import { JourneyObserver } from './lib/journey-observer';
import { SessionProvider } from './api/session';
import { ChatDraftsProvider } from './pages/chats/drafts';
import { ReviewDraftsProvider } from './pages/student/review-drafts';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { publicRoutes } from './routes/public';
import { requestRoutes } from './routes/requests';
import { studentRoutes } from './routes/student';
import { tutorRoutes } from './routes/tutor';
import { tutorProfileRoutes } from './routes/tutorprofile';
import { ToastProvider } from './ui';
import { RouteLoading } from './ui/route-status';
import './tr.css';
import './home.css';
import './ui/kit.css';
import './ui/surfaces.css';
import './ui/liquid-motion.css';
import './ui/motion.css';
import './ui/redesign.css';
import './ui/desktop.css';
import './ui/tutor-card.css';
import './ui/tutor-card-sketch.css';
import './ui/assistant.css';
import './ui/sky.css';
import './ui/pearl.css';
import './ui/workspace.css';
import './ui/controls-glass.css';
import './ui/compact-layout.css';
import { useRevealOnScroll } from './ui/motion';

const NotFoundPage = lazy(() => import('./pages/public/notfound'));

function resetPageScroll() {
  // Native fragment navigation can run before React hydrates. An unconditional
  // reset here sends a just-opened legal section back to the top on WebKit.
  // Leave anchor placement (including a lazily mounted target) to the route.
  if (window.location.hash) return;
  document.querySelector('.trk-task-viewport main')?.scrollTo({ top: 0, behavior: 'instant' });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/** Reset the document at mount and on page changes, without jumping on filter edits. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useRevealOnScroll(pathname);
  useEffect(() => {
    const resetOnRestore = (event: PageTransitionEvent) => {
      if (event.persisted) resetPageScroll();
    };
    window.addEventListener('pageshow', resetOnRestore);
    return () => window.removeEventListener('pageshow', resetOnRestore);
  }, []);
  useLayoutEffect(() => {
    resetPageScroll();
  }, [pathname]);
  return null;
}

// <base href> указывает на корень приложения. Один "#main" уводил бы из анкеты на главную.
function SkipToMain() {
  const { pathname, search } = useLocation();
  const href = useHref({ pathname, search, hash: '#main' });
  return <a className="skip-link" href={href} onClick={(event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById('main');
    if (!target) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
    resetPageScroll();
  }}>К содержимому</a>;
}

export function NewApp() {
  const { pathname } = useLocation();
  return (
    <SessionProvider>
      <div className="tr">
        <JourneyObserver />
        <ToastProvider>
          {/* Keep the skip link and in-memory drafts available even while a
              lazy route is pending. A path change replaces the old boundary,
              not an offscreen main with another loading main. Search/hash
              changes keep the current route mounted. */}
          <SkipToMain />
          <FavoritesProvider><ChatDraftsProvider>
            <ReviewDraftsProvider>
              <Suspense key={pathname} fallback={<RouteLoading />}>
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
            </ReviewDraftsProvider>
          </ChatDraftsProvider></FavoritesProvider>
        </ToastProvider>
      </div>
    </SessionProvider>
  );
}
