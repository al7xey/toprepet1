import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { Section } from '../../ui';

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
