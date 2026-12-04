import { AppLayout } from '../../layout/layouts';
import { Button, Card, PageHeader } from '../../ui';
export default function PaymentInformation() {
 return <AppLayout role="tutor" narrow><PageHeader title="Оплата и размещение" /><Card><h2 className="trk-cardtitle">Оплата напрямую репетитору</h2><p>Стоимость и способ оплаты занятий ученик и репетитор согласуют между собой. TopRepet не принимает оплату уроков и не перечисляет её преподавателям.</p><p className="muted">Размещение анкет будет доступно по подписке. Тарифы пока не опубликованы.</p><Button variant="line" to="/help">Помощь</Button></Card></AppLayout>;
}
