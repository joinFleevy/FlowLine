import { useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { BlockerOverlay } from './overlays/BlockerOverlay';
import { BreakOverlay } from './overlays/BreakOverlay';
import { PillOverlay } from './overlays/PillOverlay';
import { QuickCaptureOverlay } from './overlays/QuickCaptureOverlay';

export default function App() {
  const [hash, setHash] = useState(window.location.hash);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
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
  return <AppShell />;
}
