import { useState } from 'react';
import { api } from '../../api';
import { useMutation, useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { Button, Section, useToast } from '../../ui';

/** «В избранное» для ученика: список хранится на сервере, поэтому виден с любого устройства. */
export function FavoriteButton({ tutorId }: { tutorId: string }) {
  const { user } = useSession();
  const toast = useToast();
  const list = useQuery(user?.role === 'student' ? 'favorites' : null, () => api.listFavorites());
  const [override, setOverride] = useState<boolean | null>(null);
  const toggle = useMutation(async (next: boolean) => { if (next) await api.addFavorite(tutorId); else await api.removeFavorite(tutorId); return next; });
  if (user?.role !== 'student') return null;
  const on = override ?? Boolean(list.data?.some((t) => t.id === tutorId));
  return (
    <Button variant="line" size="lg" block icon="star" loading={toggle.pending} aria-pressed={on}
      onClick={async () => { const next = await toggle.run(!on); if (next !== undefined) { setOverride(next); toast(next ? 'Добавили в избранное' : 'Убрали из избранного'); } }}>
      {on ? 'В избранном' : 'В избранное'}
    </Button>
  );
}

/** Бесплатные тематические материалы репетитора. Раздела нет, пока нет ни одного материала. */
export function MaterialsSection({ tutorId }: { tutorId: string }) {
  const materials = useQuery(`materials-${tutorId}`, () => api.listTutorMaterials(tutorId));
  if (!materials.data?.length) return null;
  return (
    <>
      <hr className="rule" />
      <Section title="Бесплатные материалы">
        <div className="pf-materials">
          {materials.data.map((m) => (
            <details key={m.id} className="pf-material">
              <summary><b>{m.title}</b>{m.subject && <span className="muted">{m.subject}</span>}</summary>
              <p>{m.body}</p>
            </details>
          ))}
        </div>
      </Section>
    </>
  );
}
