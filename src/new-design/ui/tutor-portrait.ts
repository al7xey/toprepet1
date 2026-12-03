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
    const [red, green, blue] = edge;
    const warm = red >= green && green >= blue && red - blue > 8;
    const light = warm || red * 0.2126 + green * 0.7152 + blue * 0.0722 >= 118;
    const tone = light ? 255 : 22;
    const blend = (amount: number) => `rgb(${edge.map((channel) => Math.round(channel + (tone - channel) * amount)).join(' ')})`;
    const brandTint = (amount: number) => `color-mix(in srgb, var(--accent) ${amount}%, #fff)`;
    const warmth = Math.min(20, 10 + Math.round((red - blue) / 8));

    return {
      '--portrait-tint': warm ? brandTint(warmth + 5) : `rgb(${edge.join(' ')})`,
      '--portrait-panel': warm ? brandTint(warmth) : blend(light ? 0.24 : 0.22),
      '--portrait-base': warm ? brandTint(Math.round(warmth / 2)) : blend(light ? 0.46 : 0.45),
      '--portrait-ink': light ? 'var(--ink)' : '#fff',
      '--portrait-muted': light ? 'var(--muted)' : '#e1e6ee',
      '--portrait-badge': light ? 'rgb(32 40 56 / 10%)' : 'rgb(255 255 255 / 13%)',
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
