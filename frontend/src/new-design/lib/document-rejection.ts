import type { DocumentRejectionReason } from '../api/types';

export const rejectionReason: Record<DocumentRejectionReason, { label: string; instruction: string }> = {
  unreadable: { label: 'Текст не читается', instruction: 'Загрузите более чёткий снимок без бликов.' },
  incomplete: { label: 'Видна не вся страница', instruction: 'Загрузите фото всех нужных страниц целиком.' },
  wrong_type: { label: 'Не подтверждает квалификацию', instruction: 'Загрузите диплом или сертификат.' },
  other: { label: 'Другая причина', instruction: 'Замените документ по комментарию модератора.' },
};
