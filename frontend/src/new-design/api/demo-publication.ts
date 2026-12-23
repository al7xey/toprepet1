import {ApiError, type Api} from './contract';

export const staticDraftNotice = 'В статическом демо черновик остаётся в этом браузере. Для отправки на проверку нужен локальный сервер.';

// Do not let a static example present a draft as approved or impersonate the moderator.
export function guardOfflineSubmission(base:Api):Api {
  if (base.mode !== 'mock') return base;
  return {...base, async submitMyProfile() {
    const profile=await base.getMyProfile();
    if(profile.status==='draft') throw new ApiError(staticDraftNotice,409,'offline_draft');
    return base.submitMyProfile();
  }};
}
