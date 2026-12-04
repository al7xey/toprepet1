import { AppLayout } from '../../layout/layouts';
import { Button, Card, PageHeader } from '../../ui';
import { publicAssetPath } from '../../../shared/lib/public-assets';
export default function PaymentInformation() {
 return <AppLayout role="tutor" narrow><PageHeader title="Оплата и размещение" /><Card><img src={publicAssetPath('/illustrations/guarantee.svg')} width={640} height={480} style={{width:'100%',height:'auto',maxWidth:320,alignSelf:'center'}} alt="Помощь с вопросами по занятию" /><h2 className="trk-cardtitle">Оплата напрямую репетитору</h2><p>Стоимость и способ оплаты занятий ученик и репетитор согласуют между собой. TopRepet не принимает оплату уроков и не перечисляет её преподавателям.</p><p className="muted">Размещение анкет будет доступно по подписке. Тарифы пока не опубликованы.</p><Button variant="line" to="/help">Помощь</Button></Card></AppLayout>;
}
