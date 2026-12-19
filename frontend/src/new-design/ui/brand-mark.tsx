import { publicAssetPath } from '../../shared/lib/public-assets';

/** Same company mark in the page header and in the assistant's avatar. */
export function BrandMark({ size, className }: { size?: number; className?: string }) {
  return <img className={className ? `trk-brand-mark ${className}` : "trk-brand-mark"} src={publicAssetPath('images/toprepet-mark.svg')}
    width={size} height={size} alt="" draggable={false} />;
}
