import { lazy, Suspense, useEffect, useState } from 'react';
import { BlockerOverlay } from './overlays/BlockerOverlay';
import { BreakOverlay } from './overlays/BreakOverlay';
import { PillOverlay } from './overlays/PillOverlay';
import { QuickCaptureOverlay } from './overlays/QuickCaptureOverlay';

const AppShell = lazy(() => import('./components/AppShell').then((m) => ({ default: m.AppShell })));

export default function App() {
  const [hash, setHash] = useState(window.location.hash);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const apply = (resolved?: 'dark' | 'light') => {
      if (resolved === 'light' || resolved === 'dark') {
        document.documentElement.dataset.theme = resolved;
      }
    };
    void window.flowline.getLiveState().then((s) => apply(s.resolved_theme));
    return window.flowline.onLiveState((s) => apply(s.resolved_theme));
  }, []);

  if (hash.startsWith('#/pill')) {
    return <PillOverlay />;
  }
  if (hash.startsWith('#/blocker')) {
    return <BlockerOverlay />;
  }
  if (hash.startsWith('#/break')) {
    return <BreakOverlay />;
  }
  if (hash.startsWith('#/capture')) {
    return <QuickCaptureOverlay />;
  }
  return (
    <Suspense fallback={null}>
      <AppShell />
    </Suspense>
  );
}
