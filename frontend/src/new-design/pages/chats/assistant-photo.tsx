import { useEffect, useRef, useState } from 'react';
import type { AssistantStatus } from '../../api/types';
import { Button, FormError, Modal, TextArea } from '../../ui';

const MAX_CAPTION = 500;
const FRAME = { left: 0, right: 0, top: 0, bottom: 0 };
const EDGES = { left: 'Слева', right: 'Справа', top: 'Сверху', bottom: 'Снизу' } as const;
type Frame = typeof FRAME;

async function selectedPhoto(file: File, image: HTMLImageElement, frame: Frame): Promise<File> {
  if (!Object.values(frame).some(Boolean)) return file;
  const { naturalWidth, naturalHeight } = image;
  const x = Math.floor(naturalWidth * frame.left / 100);
  const y = Math.floor(naturalHeight * frame.top / 100);
  const width = Math.max(1, Math.ceil(naturalWidth * (1 - frame.right / 100)) - x);
  const height = Math.max(1, Math.ceil(naturalHeight * (1 - frame.bottom / 100)) - y);
  const scale = Math.min(1, 1600 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw Error('Не удалось подготовить обрезанное фото.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
  const cropped = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!cropped) throw Error('Не удалось подготовить обрезанное фото.');
  return new File([cropped], 'task.jpg', { type: 'image/jpeg' });
}

export function PhotoReview({ file, status, caption, onCaption, onClose, onSend, error }: {
  file: File;
  status: AssistantStatus;
  caption: string;
  onCaption: (text: string) => void;
  onClose: () => void;
  onSend: (file: File, caption: string) => Promise<boolean>;
  error?: string | null;
}) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [problem, setProblem] = useState('');
  const [frame, setFrame] = useState(FRAME);
  const image = useRef<HTMLImageElement>(null);
  const captionLength = [...caption.trim()].length;
  const cropSummary = (Object.keys(EDGES) as (keyof Frame)[])
    .filter((edge) => frame[edge] > 0)
    .map((edge) => `${EDGES[edge].toLowerCase()}\u00a0${frame[edge]}%`)
    .join(', ');

  useEffect(() => {
    const node = image.current;
    if (!node) return;
    const preview = URL.createObjectURL(file);
    node.src = preview;
    return () => { node.removeAttribute('src'); URL.revokeObjectURL(preview); };
  }, [file]);

  const send = async () => {
    if (busyRef.current || !ready || !image.current || captionLength > MAX_CAPTION) return;
    busyRef.current = true;
    setBusy(true);
    setProblem('');
    try { await onSend(await selectedPhoto(file, image.current, frame), caption.trim()); }
    catch { setProblem('Не удалось обрезать фото. Выберите его заново или сбросьте обрезку.'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const close = () => { if (!busyRef.current) onClose(); };
  return <Modal open dismissible={!busy} onClose={close} title="Проверьте фото задания" className="as-photo-review" formActions={{
    primary: <Button type="button" loading={busy} disabled={!ready || captionLength > MAX_CAPTION} onClick={() => void send()}>Отправить фото</Button>,
    secondary: <Button type="button" variant="line" disabled={busy} onClick={close}>Отмена</Button>,
  }}>
    <p>Оставьте в кадре только задание. Уберите имена, лица, контакты и документы.</p>
    <img className="as-photo-preview" ref={image} alt="Локальный предпросмотр фото задания"
      style={{ clipPath: `inset(${frame.top}% ${frame.right}% ${frame.bottom}% ${frame.left}%)` }}
      onLoad={() => {
        const el = image.current;
        if (el && el.naturalWidth * el.naturalHeight <= 20_000_000) setReady(true);
        else setProblem('Фото слишком большое: до 20 мегапикселей.');
      }} onError={() => setProblem('Не удалось открыть фото. Выберите JPG, PNG или WebP.')} />
    <details className="as-crop">
      <summary>{cropSummary ? `Обрезка: ${cropSummary}` : 'Обрезать фото'}</summary>
      {Object.entries(EDGES).map(([edge, label]) => {
        const side = edge as keyof Frame;
        const opposite = ({ left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const)[side];
        return <label className="as-crop-side" key={edge}>{label} <input type="range" min={0} max={90 - frame[opposite]} value={frame[side]} disabled={!ready || busy}
          onChange={(e) => setFrame((value) => ({ ...value, [side]: Number(e.target.value) }))} /> <output>{frame[side]}%</output></label>;
      })}
      <Button type="button" variant="line" disabled={busy || !cropSummary} onClick={() => {setFrame(FRAME);setProblem('');}}>Сбросить обрезку</Button>
    </details>
    <TextArea rows={2} label="Подпись к фото" hint={`${captionLength} / ${MAX_CAPTION}`} error={captionLength > MAX_CAPTION ? 'Сократите подпись перед отправкой.' : undefined}
      value={caption} disabled={busy} onChange={(e) => onCaption(e.target.value)} />
    <p className="muted as-photo-privacy">{status.photoProvider === 'gigachat' ? 'Фото и подпись отправляются в GigaChat только для разбора задания.' : 'Фото обрабатывает тестовый помощник TopRepet.'}
      {status.photoMaxAgeSeconds && <> Временную копию привязываем к заданию на срок до {Math.ceil(status.photoMaxAgeSeconds / 60)} мин и удаляем после обработки.</>}</p>
    <FormError error={problem || error} />
  </Modal>;
}
