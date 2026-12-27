import { createContext, useContext } from 'react';
import type { Query } from '../api/hooks';
import type { Conversation, Notification, Role } from '../api/types';

export type RouteShellKind = 'public' | 'cabinet';
export interface PageLayoutOptions {
  narrow?: boolean;
  tight?: boolean;
  bareMobile?: boolean;
  hideSignIn?: boolean;
  chat?: 'list' | 'thread';
  notificationList?: Pick<Query<Notification[]>,'data'|'reload'>;
  conversationList?: Pick<Query<Conversation[]>,'data'|'reload'>;
}
interface MountedShell {
  kind: RouteShellKind;
  role?: Role;
  pathname: string;
  publish: (pathname: string, options: PageLayoutOptions) => void;
}
export const RouteShellContext = createContext<MountedShell | null>(null);
export const useRouteShell = () => useContext(RouteShellContext);
