import { useLayoutEffect } from 'react';
import { AppLayout } from '../../layout/layouts';
import { AssistantPanel } from './assistant';

export default function AssistantWorkspace() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add('trk-conversation-open');
    return () => { root.classList.remove('trk-conversation-open'); };
  }, []);
  return (
    <AppLayout role="student" chat="thread">
      <div className="tg open assistant-workspace">
        <section className="tg-main" aria-label="Рабочее пространство ИИ-помощника">
          <AssistantPanel />
        </section>
      </div>
    </AppLayout>
  );
}
