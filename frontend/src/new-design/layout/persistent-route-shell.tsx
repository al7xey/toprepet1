import { Component, Fragment, Suspense, useCallback, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useSession } from '../api/session';
import { RouteFailure, RouteLoading } from '../ui/route-status';
import { AppFrame, PublicFrame } from './layouts';
import { RouteShellContext, type PageLayoutOptions } from './route-shell-context';
import { routeShellPolicy } from './route-shell-policy';

function isChunkError(error: unknown) {
  return error instanceof Error && /dynamically imported module|importing a module script failed|loading chunk|chunkloaderror|unable to preload css|failed to fetch/i.test(error.name+' '+error.message);
}

/** Retry an ordinary render failure locally. Browser module failures are
 * cached by React.lazy and the module loader; only an explicit retry can
 * safely request a document reload for those. Never reload automatically
 * during routine tab changes or flash away the authenticated navigation. */
class PageBoundary extends Component<{ children: ReactNode; resetKey: string },{failed:boolean;chunk:boolean;routeKey:string;retry:number}> {
  state={failed:false,chunk:false,routeKey:this.props.resetKey,retry:0};
  static getDerivedStateFromError(error:unknown) { return {failed:true,chunk:isChunkError(error)}; }
  static getDerivedStateFromProps(props:{resetKey:string},state:{routeKey:string}) {
    return props.resetKey!==state.routeKey?{failed:false,chunk:false,routeKey:props.resetKey}:null;
  }
  componentDidCatch(error:unknown) { console.error(error); }
  retry = () => {
    if(navigator.onLine===false)return;
    if(this.state.chunk){window.location.reload();return;}
    this.setState(state=>({failed:false,chunk:false,retry:state.retry+1}));
  };
  render() {
    return this.state.failed
      ? <RouteFailure inline onRetry={this.retry}/>
      : <Fragment key={this.state.retry}>{this.props.children}</Fragment>;
  }
}

export function PersistentRouteShell({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const session=useSession();
  const policy=routeShellPolicy(pathname,session);
  const identity=policy?.kind==='cabinet' ? session.user?.id+':'+policy.role : policy?.kind;
  const [reported, setReported]=useState<{identity:string|undefined;path:string;options:PageLayoutOptions}>();
  const publish=useCallback((path:string,options:PageLayoutOptions)=>{
    setReported({identity,path,options});
  },[identity]);
  const kind=policy?.kind,role=policy?.role;
  const context=useMemo(()=>kind?{kind,role,pathname,publish}:null,[kind,role,pathname,publish]);
  // Redirects/role-check failures remain outside the private frame; only a
  // verified workspace with a matching role owns the authenticated chrome.
  if(!policy) return <Suspense key={pathname} fallback={<RouteLoading/>}>{children}</Suspense>;
  const page=reported?.path===pathname&&reported.identity===identity?reported.options:undefined;
  const options={...policy,...page};
  const content=<RouteShellContext.Provider value={context}>
    <PageBoundary resetKey={pathname+search}>
      {/* Remount page-local form state only on a real pathname change;
          the outer shell and its nav/gesture refs are never keyed by this. */}
      <Suspense key={pathname} fallback={<RouteLoading inline/>}>{children}</Suspense>
    </PageBoundary>
  </RouteShellContext.Provider>;
  return policy.kind==='cabinet'&&policy.role
    ? <AppFrame key={identity} role={policy.role} narrow={options.narrow} chat={options.chat}
        conversationList={options.conversationList} notificationList={options.notificationList}>{content}</AppFrame>
    : <PublicFrame key="public" tight={options.tight} narrow={options.narrow} bareMobile={options.bareMobile} hideSignIn={options.hideSignIn}>{content}</PublicFrame>;
}
