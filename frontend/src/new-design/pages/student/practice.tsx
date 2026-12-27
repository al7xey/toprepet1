import {api} from '../../api';
import {useSession} from '../../api/session';
import {AppLayout} from '../../layout/layouts';
import {Button,Card,PageHeader} from '../../ui';
import { previewPrice } from '../../lib/product-terms';
import {PersonalPlan} from './personal-plan';
import './practice.css';

export default function PracticePage(){
  const {user}=useSession();
  return <AppLayout role="student" narrow><PageHeader title="Моя подготовка" back={{to:'/me/account',label:'В профиль'}}/>
    {user&&api.practice?<PersonalPlan student={user.id} timezone={user.timezone} full/>:<div className="practice-fallback-stack"><Card className="practice-fallback"><div><h2>План подготовки пока недоступен</h2><p>Обычные тесты по-прежнему доступны бесплатно.</p></div><div className="practice-fallback-actions"><Button to="/learn">Открыть тесты</Button></div></Card><Card className="practice-fallback plan-surface plan-surface--plus"><div><h2>Plus</h2><p>Тренировки по темам и повторение ошибок.</p><p className="practice-offer-terms">{previewPrice.plus} ₽ за 30 дней</p></div><div className="practice-fallback-actions"><Button variant="line" to="/pricing/#pricing-student">Сравнить тарифы</Button></div></Card></div>}
  </AppLayout>;
}
