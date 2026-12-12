import { useSyncExternalStore } from 'react';

const subscribe = () => () => undefined;
const clientSnapshot = () => true;
const serverSnapshot = () => false;

/** Отправка становится доступной после подключения React, поля остаются нативными. */
export function useCredentialFormReady() {
  return useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
}
