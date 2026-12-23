import { previewPrice, proBenefits } from '../../lib/product-terms';
import { PublicLayout } from '../../layout/layouts';
import { Button, Card, PageHeader } from '../../ui';
import '../../ux-account-surfaces.css';

const plans = [
  { name: 'Бесплатно', price: '0 ₽', audience: 'Для всех', text: 'Каталог, общение и одна активная заявка ученика. Одобренная анкета, входящие обращения, запись, обычные тесты и базовая статистика за 30 дней тоже бесплатны.', action: 'Найти репетитора', to: '/teachers' },
  { name: 'Plus', price: previewPrice.plus + ' ₽', audience: 'Для ученика', text: 'Персональные тренировки, несколько активных заявок и фото в ИИ-чате, когда доступно распознавание.', action: 'Условия Plus', to: '/account/subscription?product=plus' },
  { name: 'Pro', price: previewPrice.pro + ' ₽', audience: 'Для преподавателя', benefits: proBenefits, action: 'Условия Pro', to: '/account/subscription?product=pro' },
];

export default function PricingPage() {
  return <PublicLayout tight><PageHeader title="Тарифы" />
    <div className="account-pricing-grid">{plans.map((plan, index) => <Card as="article" key={plan.name} className="account-pricing-card">
      <span className="muted sm">{plan.audience}</span>
      <h2 className="trk-cardtitle account-price-line"><span>{plan.name}</span><span className="trk-sr"> · </span>
        <span className="account-price-amount">{plan.price}{index > 0 && <small> за 30 дней</small>}</span></h2>
      {plan.benefits ? <ul>{plan.benefits.map(benefit => <li key={benefit}>{benefit}</li>)}</ul> : <p>{plan.text}</p>}<Button to={plan.to} variant="line">{plan.action}</Button>
    </Card>)}</div>
    <p className="account-pricing-note">Пробные 30 дней включаются по желанию, без карты и автопродления. Покупок за деньги пока нет. Уроки оплачиваются напрямую преподавателю.</p>
  </PublicLayout>;
}
