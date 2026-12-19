import { useLocation, useNavigate } from 'react-router-dom';

export const STUDENT_TOOL_ORIGIN = { fromStudents: true };
export type StudentTool = '/tutor/history' | '/tutor/materials';

// Keep only the originating control, on the listing's own history entry.
export function rememberStudentTool(tool: StudentTool) {
  try {
    const current = window.history.state;
    window.history.replaceState({ ...current, usr: { ...current?.usr, studentTool: tool } }, '');
  } catch {
    // The link still works when browser history writes are restricted.
  }
}

export function useStudentsBack() {
  const location = useLocation();
  const navigate = useNavigate();
  const { fromStudents } = (location.state as typeof STUDENT_TOOL_ORIGIN | null) ?? {};
  return fromStudents && window.history.state?.idx > 0
    ? { onClick: () => { void navigate(-1); }, label: 'Ученики' }
    : { to: '/tutor/students', label: 'Ученики' };
}
