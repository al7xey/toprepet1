import { useEffect, useState, type ComponentType } from 'react';
import type { GlassLayerProps } from '../../shared/ui/liquid-glass/glass-layer';

// A single optional lens. Keep the existing header as the first paint, the
// fallback, and the only interactive layer. No renderer in forms or cabinets.
const noEffect = '(min-width: 961px), (prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)';
const optics = {
  refraction: 1.1, bendMode: 'radial', bendDepth: 0.7, bendCurve: 10,
  borderAlpha: 0, outlineAlpha: 0, dispersion: 0, cursorLight: true, light: 0.24, shadow: 0,
  dark: { tintColor: '#ffffff', tint: 0.37, borderAlpha: 0, outlineAlpha: 0 },
  tintColor: '#ffffff',
} satisfies GlassLayerProps['optics'];

export default function PublicHeaderGlass() {
  const [Layer, setLayer] = useState<ComponentType<GlassLayerProps> | null>(null);
  useEffect(() => {
    const preference = window.matchMedia(noEffect);
    let active = true;
    const sync = () => {
      if (preference.matches) {
        setLayer(null);
        return;
      }
      void import('../../shared/ui/liquid-glass/glass-layer').then(({ GlassLayer }) => {
        if (active && !preference.matches) setLayer(() => GlassLayer);
      }).catch(() => { /* An optional effect must never take down navigation. */ });
    };
    sync();
    preference.addEventListener('change', sync);
    return () => {
      active = false;
      preference.removeEventListener('change', sync);
    };
  }, []);
  return Layer ? (
    <div className="trh-glass-lens" data-glass-host aria-hidden="true">
      <Layer backdrop=".trh-page" except=".trh-public-nav-slot, form, [role=dialog], dialog, footer"
        tint={0.37} blur={4} optics={optics} swell={false} pull={false} slack={{ fixedWidth: true }} />
    </div>
  ) : null;
}
