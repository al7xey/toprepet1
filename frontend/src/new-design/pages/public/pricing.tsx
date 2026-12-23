import { PublicLayout } from '../../layout/layouts';
import { Button, Card, PageHeader } from '../../ui';

export default function PricingPage() {
  return <PublicLayout tight><PageHeader title="Тарифы" />
    <div className="trk-form">
      <Card><h2 className="trk-cardtitle">Бесплатно · 0 ₽</h2>
        <p>Каталог, общение и одна активная заявка ученика. Базовое размещение одобренной анкеты бесплатно.</p>
        <Button to="/teachers" variant="line">Найти репетитора</Button></Card>
      <Card><h2 className="trk-cardtitle">Плюс · 199 ₽ за 30 дней</h2>
        <p>Для ученика: персональная практика, несколько активных заявок и фото для ИИ при доступном распознавании.</p>
        <Button to="/account/subscription?product=plus" variant="line">Условия Плюса</Button></Card>
      <Card><h2 className="trk-cardtitle">Pro · 490 ₽ за 30 дней</h2>
        <p>Для преподавателя: отклики и приоритет размещения. Количество обращений не гарантируется.</p>
        <Button to="/account/subscription?product=pro" variant="line">Условия Pro</Button></Card>
      <p>Пробные 30 дней включаются по желанию. Без привязки карты и автопродления. Покупок за деньги пока нет. Уроки оплачиваются напрямую преподавателю.</p>
    </div></PublicLayout>;
}
