import {api} from '../../api';
import {useSession} from '../../api/session';
import {AppLayout} from '../../layout/layouts';
import {Button,PageHeader} from '../../ui';
import {PersonalPlan} from './personal-plan';

export default function PracticePage(){
  const {user}=useSession();
  return <AppLayout role="student" narrow><PageHeader title="Моя подготовка" back={{to:'/me/account',label:'В профиль'}}/>
    {user&&api.practice?<PersonalPlan student={user.id} full/>:<Button to="/learn" variant="line">Открыть бесплатные тесты</Button>}
  </AppLayout>;
}
