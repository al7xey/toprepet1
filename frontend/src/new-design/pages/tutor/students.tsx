import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../../api';
import { useQuery } from '../../api/hooks';
import { useSession } from '../../api/session';
import { AppLayout } from '../../layout/layouts';
import { lessonWhenLabel } from '../../lib/format';
import { Button, Card, EmptyState, PageHeader, QueryView, Note, SearchField } from '../../ui';
import "./tutor-students-layout.css";
import { MemberFacts, MemberIdentity } from '../shared/member-records';
import {useTutorViewState} from './tutor-view-state';
import { STUDENT_TOOL_ORIGIN, rememberStudentTool, type StudentTool } from './student-tools-navigation';

/** Ученики: с кем были уроки и когда следующий. */
export default function TutorStudentsPage() {
  const [query,setQuery] = useTutorViewState('students-query');
  const [visible,setVisible]=useState(12);
  const normalize = (value:string) => value.toLocaleLowerCase('ru').replaceAll('ё','е').trim();
  const { state } = useLocation();
  const tools = useRef<HTMLElement>(null);
  const returnTool = (state as { studentTool?: StudentTool } | null)?.studentTool;
  useLayoutEffect(() => {
    if (returnTool !== '/tutor/history' && returnTool !== '/tutor/materials') return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      const target = tools.current?.querySelector<HTMLAnchorElement>(`a[href$="${returnTool}"]`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [returnTool]);
  const students = useQuery('my-students', () => api.listMyStudents());
  const { user } = useSession();
  const chats = useQuery(user ? `chats-${user.id}` : null, () => api.listConversations());
  const denied = chats.status === 401 || chats.status === 403;
  const conversations = new Map((chats.error || chats.loading ? [] : chats.data ?? []).map(c => [c.studentId, c.id]));
  return (
    <AppLayout role="tutor" conversationList={chats}>
      <PageHeader title="Ученики" />
      <nav ref={tools} className="trk-student-tools mr-tools" aria-label="Работа с учениками">
        <Button to="/tutor/history" state={STUDENT_TOOL_ORIGIN} onClick={() => rememberStudentTool('/tutor/history')} variant="line" size="s">Истории учеников</Button>
        <Button to="/tutor/materials" state={STUDENT_TOOL_ORIGIN} onClick={() => rememberStudentTool('/tutor/materials')} variant="line" size="s">Материалы</Button>
      </nav>
      <QueryView query={{...students,data:students.error?undefined:students.data}} empty={(items) => (items.length ? null : <EmptyState icon="person-plus" title="Учеников пока нет" text="Когда кто-то запишется на урок или знакомство, он появится здесь." actions={<Button to="/tutor/schedule?view=week" variant="line">Настроить расписание</Button>} />)}>
        {(items) => {
          const searchable=items.length>3 || !!query;
          const needle=normalize(query);
          const matches=(searchable && needle ? items.filter(s=>normalize(s.name).includes(needle) || normalize(s.note ?? '').includes(needle)) : [...items])
            .sort((a,b)=>(a.nextLesson ? Date.parse(a.nextLesson):Infinity)-(b.nextLesson ? Date.parse(b.nextLesson):Infinity) || a.name.localeCompare(b.name,'ru'));
          return (<>
            {searchable && <SearchField value={query} onChange={value=>{setQuery(value);setVisible(12);}} label="Поиск учеников" placeholder="Имя или предмет" />}
            {searchable && query.trim() && <output className="muted">{matches.length ? 'Найдено: '+matches.length : 'Ученики не найдены'}</output>}
            {searchable && query.trim() && !matches.length && <Button variant="line" size="s" onClick={()=>{setQuery('');setVisible(12);}}>Все ученики</Button>}
            {chats.loading && <output className="muted sm">Проверяем переписки…</output>}
            {chats.error && <Note tone="bad" action={denied ? undefined : <Button size="s" variant="line" onClick={chats.reload}>Повторить</Button>}>
              {denied ? 'Нет доступа к перепискам.' : 'Не удалось загрузить переписки.'}
            </Note>}
            <div className="mr-list mr-roster">
            {matches.slice(0,visible).map((s) => {
              const chat = conversations.get(s.id);
              return (
              <Card key={s.id} as="article" className="mr-member-card">
                <MemberIdentity name={s.name} detail={s.note} />
                <MemberFacts entries={[['Следующий урок', s.nextLesson ? lessonWhenLabel(s.nextLesson) : 'Не назначен'], ['Проведено уроков', String(s.lessonsCount)]]} />
                {!chat && !chats.loading && !chats.error && <p className="muted sm">Переписка еще не началась.</p>}
                {chat && <div className="mr-actions"><Button to={`/tutor/chats/${encodeURIComponent(chat)}`} state={{ from: '/tutor/students' }}>Открыть переписку</Button></div>}
              </Card>
            );})}
            {matches.length>visible&&<Button variant="line" onClick={()=>setVisible(v=>v+12)}>Показать еще ({matches.length-visible})</Button>}
          </div>
        </>);}}
      </QueryView>
    </AppLayout>
  );
}
