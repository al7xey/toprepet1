import {previewPrice,proBenefits} from '../../lib/product-terms';
import { PublicLayout } from '../../layout/layouts';
import { Button, Card, PageHeader } from '../../ui';

export default function PricingPage() {
  return <PublicLayout tight><PageHeader title="Тарифы" />
    <div className="trk-form">
      <Card><h2 className="trk-cardtitle">Бесплатно · 0 ₽</h2>
        <p>Каталог, общение и одна активная заявка ученика. Одобренная анкета, входящие обращения, запись, обычные тесты и базовая статистика за 30 дней тоже бесплатны.</p>
        <Button to="/teachers" variant="line">Найти репетитора</Button></Card>
      <Card><h2 className="trk-cardtitle">Plus · {previewPrice.plus} ₽ за 30 дней</h2>
        <p>Для ученика: персональная практика, несколько активных заявок и фото для ИИ при доступном распознавании.</p>
        <Button to="/account/subscription?product=plus" variant="line">Условия Plus</Button></Card>
      <Card><h2 className="trk-cardtitle">Pro · {previewPrice.pro} ₽ за 30 дней</h2>
        <ul>{proBenefits.map(b=><li key={b}>{b}</li>)}</ul>
        <Button to="/account/subscription?product=pro" variant="line">Условия Pro</Button></Card>
      <p>Пробные 30 дней включаются по желанию. Без привязки карты и автопродления. Покупок за деньги пока нет. Уроки оплачиваются напрямую преподавателю.</p>
    </div></PublicLayout>;
}
