import type { TutorDocument } from '../api/types';

export const attachmentUnavailable = (doc: TutorDocument) => doc.status === 'checking' && !doc.downloadUrl;
const labels = {
  uploaded: { text: 'Загружен', tone: 'neutral' },
  checking: { text: 'На проверке', tone: 'wait' },
  approved: { text: 'Проверен', tone: 'ok' },
  rejected: { text: 'Отклонён', tone: 'bad' },
} as const;
export const ownerDocumentStatus = (doc: TutorDocument) => attachmentUnavailable(doc)
  ? { text: 'Файл недоступен', tone: 'bad' as const }
  : labels[doc.status];
