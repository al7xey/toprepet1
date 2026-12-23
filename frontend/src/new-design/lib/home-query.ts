export function homeQuery(state: unknown): string {
  return state && typeof state === 'object' && 'homeQuery' in state && typeof state.homeQuery === 'string'
    ? state.homeQuery.trim().slice(0, 200) : '';
}
