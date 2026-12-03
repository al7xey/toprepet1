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
    context.drawImage(image, 0, naturalHeight * 0.4, naturalWidth, naturalHeight * 0.5, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    const channels = [0, 0, 0];
    let weight = 0;
    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3] / 255;
      channels[0] += data[index] * alpha;
      channels[1] += data[index + 1] * alpha;
      channels[2] += data[index + 2] * alpha;
      weight += alpha;
    }
    if (!weight) return;
    const edge = channels.map((channel) => Math.round(channel / weight));
    // Keep the hue, with a ceiling on brightness behind white and orange text.
    const shade = Math.min(0.72, 60 / Math.max(...edge, 1));
    const panel = edge.map((channel) => Math.round(channel * shade + 8));
    return {
      '--portrait-tint': `rgb(${edge.join(' ')})`,
      '--portrait-panel': `rgb(${panel.join(' ')})`,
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
