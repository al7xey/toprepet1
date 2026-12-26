import { Component, type ErrorInfo, type ReactNode, lazy, Suspense } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { Button } from '../new-design/ui/kit';

import { SeoMetadata } from './seo-metadata';
import { MetrikaTracker } from './metrika-tracker';
import { AnalyticsChoice } from './analytics-choice';
import { useScrollToSection } from './use-scroll-to-section';
import { NewApp } from '../new-design/router';
import { RouteFailure, RouteLoading } from '../new-design/ui/route-status';

function BlogRouteNotFound() {
  return (
    <div className="tr tr-route-shell">
      <main id="main" className="tr-route-result tr-route-screen" aria-labelledby="tr-route-title">
        <div className="tr-route-card">
          <h1 id="tr-route-title">Страница не найдена</h1>
          <Button to="/">На главную</Button>
        </div>
      </main>
    </div>
  );
}

const AdminBlog = lazy(() => import('../blog/admin').then(module => ({ default: module.AdminBlog })));

const chunkRetryKey = 'tr:chunk-reload:' + import.meta.url;
function retryCurrentPage() {
  if (navigator.onLine === false) return;
  // Do not immediately reload a second time if this explicit retry still fails.
  try { sessionStorage.setItem(chunkRetryKey, '1'); } catch { /* User-directed reload can still run. */ }
  window.location.reload();
}

class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { hasError: boolean; routeKey: string }> {
  state = { hasError: false, routeKey: this.props.resetKey };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error(error);
    const chunkFailure = /dynamically imported module|importing a module script failed|loading chunk|chunkloaderror|unable to preload css/i.test(error.name + ' ' + error.message);
    if (chunkFailure && navigator.onLine !== false) {
      try {
        if (!sessionStorage.getItem(chunkRetryKey)) {
          sessionStorage.setItem(chunkRetryKey, '1');
          window.location.reload();
        }
      } catch { /* The retry button remains available when storage is blocked. */ }
    }
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: { routeKey: string }) {
    // Back must recover without remounting a healthy session on every navigation.
    return state.routeKey !== props.resetKey ? { routeKey: props.resetKey, hasError: false } : null;
  }

  render() {
    if (this.state.hasError) return <RouteFailure onRetry={retryCurrentPage} />;
    return this.props.children;
  }
}

function ScrollManager() {
  useScrollToSection();
  return null;
}

export function AppContent() {
  const { pathname, search } = useLocation();
  return <ErrorBoundary resetKey={pathname + search}><SeoMetadata /><MetrikaTracker /><AppRoutes /><AnalyticsChoice /></ErrorBoundary>;
}

function AppRoutes() {
  const { pathname } = useLocation();
  // админка блога: отдельная простая оболочка, без сессии кабинетов и вне Метрики
  if (pathname === '/blog/admin' || pathname.startsWith('/blog/admin/')) {
    return (
      <Suspense key={pathname} fallback={<RouteLoading />}>
          {/* A guest redirect must not retain the old denial after a successful login. */}
          <Routes key={pathname}>
            <Route path="/blog/admin/login" element={<AdminBlog page="login" />} />
            <Route path="/blog/admin" element={<AdminBlog page="dashboard" />} />
            <Route path="/blog/admin/articles" element={<AdminBlog page="articles" />} />
            <Route path="/blog/admin/articles/new" element={<AdminBlog page="new" />} />
            <Route path="/blog/admin/articles/edit" element={<AdminBlog page="edit" />} />
            <Route path="/blog/admin/categories" element={<AdminBlog page="categories" />} />
            <Route path="*" element={<BlogRouteNotFound />} />
          </Routes>
      </Suspense>
    );
  }
  return (
    <>
      <ScrollManager />
      <NewApp />
    </>
  );
}
