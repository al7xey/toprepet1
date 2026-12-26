import {api} from '../../api';
import {useSession} from '../../api/session';
import {AppLayout} from '../../layout/layouts';
import {Button,Card,PageHeader} from '../../ui';
import {PersonalPlan} from './personal-plan';
import './practice.css';

export default function PracticePage(){
  const {user}=useSession();
  return <AppLayout role="student" narrow><PageHeader title="Моя подготовка" back={{to:'/me/account',label:'В профиль'}}/>
    {user&&api.practice?<PersonalPlan student={user.id} timezone={user.timezone} full/>:<Card className="practice-fallback"><div><h2>План подготовки пока недоступен</h2><p>Выберите тему и пройдите бесплатный тест.</p></div><Button to="/learn">Открыть тесты</Button></Card>}
  </AppLayout>;
}
