import { useEffect, useRef, useState, type CSSProperties } from 'react';

/** Sample the lower part of a portrait without keeping a second image layer. */
function readPortraitTint(image: HTMLImageElement): CSSProperties | undefined {
  const size = 24;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context || !image.naturalWidth) return;

  try {
    const { naturalWidth, naturalHeight } = image;
    const stripWidth = naturalWidth * 0.18;
    const stripTop = naturalHeight * 0.4;
    const stripHeight = naturalHeight * 0.5;
    const half = size / 2;
    // Sample both sides separately so the subject in the middle cannot tint the backdrop.
    context.drawImage(image, 0, stripTop, stripWidth, stripHeight, 0, 0, half, size);
    context.drawImage(image, naturalWidth - stripWidth, stripTop, stripWidth, stripHeight, half, 0, half, size);
    const { data } = context.getImageData(0, 0, size, size);
    const channels = [0, 0, 0];
    let totalWeight = 0;
    for (let index = 0; index < data.length; index += 4) {
      const red = data[index];
      const green = data[index + 1];
      const blue = data[index + 2];
      const brightness = (red * 0.2126 + green * 0.7152 + blue * 0.0722) / 255;
      const weight = (data[index + 3] / 255) * (0.15 + brightness);
      channels[0] += red * weight;
      channels[1] += green * weight;
      channels[2] += blue * weight;
      totalWeight += weight;
    }
    if (!totalWeight) return;
    const edge = channels.map((channel) => Math.round(channel / totalWeight));
    const linear = edge.map((channel) => {
      const srgb = channel / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    const light = luminance >= 0.184;
    return {
      '--portrait-tint': `rgb(${edge.join(' ')})`,
      '--portrait-ink': light ? '#080808' : '#fff',
      '--portrait-base': light ? 'color-mix(in srgb, var(--portrait-tint) 88%, white)' : 'var(--portrait-tint)',
    } as CSSProperties;
  } catch {
    // A cross-origin image might display normally but block canvas access.
    return undefined;
  }
}

export function useTutorPortrait(photo: string, srcSet?: string) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [palette, setPalette] = useState<{ photo: string; srcSet?: string; style: CSSProperties }>();
  const [failedPhoto, setFailedPhoto] = useState<string>();
  const failed = failedPhoto === photo;

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    let corsImage: HTMLImageElement | undefined;
    const applyTint = (source: HTMLImageElement) => {
      const style = readPortraitTint(source);
      if (!style) return false;
      setPalette({ photo, srcSet, style });
      return true;
    };
    const onLoad = () => {
      if (corsImage) corsImage.onload = null;
      if (applyTint(image)) return;
      const source = new URL(image.currentSrc || image.src, document.baseURI);
      if (!/^https?:$/.test(source.protocol) || source.origin === location.origin) return;
      corsImage = new Image();
      corsImage.crossOrigin = 'anonymous';
      corsImage.onload = () => { if (corsImage) applyTint(corsImage); };
      corsImage.src = source.href;
    };
    const onError = () => setFailedPhoto(photo);
    image.addEventListener('load', onLoad);
    image.addEventListener('error', onError);
    if (image.complete) {
      if (image.naturalWidth) onLoad();
      else if (image.currentSrc) onError();
    }
    return () => {
      image.removeEventListener('load', onLoad);
      image.removeEventListener('error', onError);
      if (corsImage) corsImage.onload = null;
    };
  }, [photo, srcSet, failed]);

  return {
    imageRef,
    failed,
    style: palette && palette.photo === photo && palette.srcSet === srcSet && !failed ? palette.style : undefined,
  };
}
