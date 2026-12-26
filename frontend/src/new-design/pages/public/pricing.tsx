import { previewPrice } from '../../lib/product-terms';
import { PublicLayout } from '../../layout/layouts';
import { api } from '../../api';
import { useSession } from '../../api/session';
import { Button, Card, PageHeader } from '../../ui';
import '../../ux-account-surfaces.css';
import './pricing.css';

const groups = [
  {
    role: 'student',
    audience: 'Ученику',
    free: [
      'Поиск репетитора, переписка и запись на урок',
      'Обычные тесты и разборы',
      '10 текстовых ответов ИИ в день',
      'Одна активная заявка на поиск репетитора',
    ],
    paid: {
      name: 'Plus',
      price: previewPrice.plus,
      benefits: [
        'Личный план, тренировки и прогресс',
        'Расширенный доступ к ИИ и разбор задач по фото',
        'Несколько активных заявок на поиск репетиторов',
        'Все возможности Free',
      ],
      action: 'Условия Plus',
      to: '/account/subscription?product=plus',
    },
  },
  {
    role: 'tutor',
    audience: 'Репетитору',
    free: [
      'Публикация одобренной анкеты в каталоге',
      'Входящие обращения, переписка и запись на урок',
      'Бесплатные материалы и базовая статистика диалогов за 30 дней',
      'Просмотр заявок учеников без отправки новых откликов',
    ],
    paid: {
      name: 'Pro',
      price: previewPrice.pro,
      benefits: [
        'Только с Pro: отклики на заявки учеников со своей ценой и сообщением',
        'Приоритет в каталоге',
        'Помощник для подготовки уроков, заданий и тестов (пока локальные шаблоны)',
        'Подробная статистика: показы, просмотры, обращения и конверсия анкеты',
        'Все возможности Free',
      ],
      action: 'Условия Pro',
      to: '/account/subscription?product=pro',
    },
  },
] as const;

export default function PricingPage() {
  const { user } = useSession();
  return <PublicLayout tight><PageHeader title="Тарифы" />
    <div className="account-pricing-groups">{groups.map(group => {
      const plan = group.paid;
      return <section key={group.role} aria-labelledby={'pricing-' + group.role} className="account-pricing-group">
        <h2 id={'pricing-' + group.role} className="trk-cardtitle">{group.audience}</h2>
        {/* The scroll rail also needs a keyboard entry when a plan has no CTA. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <section className="account-pricing-grid" aria-label="Сравнение планов" tabIndex={0}>
          <Card as="article" className="account-pricing-card">
            <h3 className="account-price-line"><span>Free</span><span className="trk-sr"> · </span><span className="account-price-amount">0 ₽</span></h3>
            <ul>{group.free.map(benefit => <li key={benefit}>{benefit}</li>)}</ul>
            {group.role === 'student'
              ? <Button to="/teachers" variant="line">Найти репетитора</Button>
              : <Button to={user?.role === 'tutor' ? '/tutor/profile' : '/for-repetitor'} variant="line">{user?.role === 'tutor' ? 'Моя анкета' : 'Как стать репетитором'}</Button>}
          </Card>
          <Card as="article" className="account-pricing-card account-pricing-paid">
            <h3 className="account-price-line"><span>{plan.name}</span><span className="trk-sr"> · </span>
              <span className="account-price-amount">{plan.price} ₽ <small>за 30 дней</small></span></h3>
            <ul>{plan.benefits.map(benefit => <li key={benefit}>{benefit}</li>)}</ul>
            {!user || group.role === user.role
              ? <Button to={plan.to}>{plan.action}</Button>
              : <>
                <p className="muted sm">Доступен в режиме {group.role === 'tutor' ? 'преподавателя' : 'ученика'}.</p>
                {user.canSwitchRole && api.switchRole && <Button to={user.role === 'tutor' ? '/tutor/account' : '/me/account'} variant="line">Сменить режим в профиле</Button>}
              </>}
          </Card>
        </section>
      </section>;
    })}</div>
    <p className="account-pricing-note">Пробные 30 дней включаются по желанию, без карты и автопродления. Покупок за деньги пока нет. Уроки оплачиваются напрямую преподавателю, комиссия за уроки — 0%.</p>
  </PublicLayout>;
}
