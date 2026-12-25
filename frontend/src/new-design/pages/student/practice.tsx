import {api} from '../../api';
import {useSession} from '../../api/session';
import {AppLayout} from '../../layout/layouts';
import {Button,EmptyState,PageHeader} from '../../ui';
import {PersonalPlan} from './personal-plan';

export default function PracticePage(){
  const {user}=useSession();
  return <AppLayout role="student" narrow><PageHeader title="Моя подготовка" back={{to:'/me/account',label:'В профиль'}}/>
    {user&&api.practice?<PersonalPlan student={user.id} timezone={user.timezone} full/>:<EmptyState icon="book" title="План подготовки пока недоступен" text="Выберите тему и пройдите бесплатный тест." actions={<Button to="/learn">Открыть бесплатные тесты</Button>} />}
  </AppLayout>;
}
