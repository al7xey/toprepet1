import { Button, Card } from '../../ui';

/** A denied queue cannot keep old names, drafts, or decisions on screen. */
export function queueAccessLost(status?: number): boolean {
  return status === 401 || status === 403;
}

export function QueueAccessLost() {
  return <Card><div className="trk-form">
    <h2 className="trk-cardtitle">Доступ к очереди закрыт</h2>
    <p role="alert">У вас больше нет доступа к этим данным.</p>
    <Button to="/">На главную</Button>
  </div></Card>;
}
