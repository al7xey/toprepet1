import {useSession} from '../../api/session';
import {BOOKING_TIMEZONE, learnerDateTime} from '../../lib/format';

/** Booking stays in Moscow time; show a second clock only when the saved
 * account zone has a different civil time on this particular lesson date. */
export function LessonLocalTime({start}:{start:string}) {
  const {user}=useSession();
  const zone=user?.timezone;
  if (!zone || zone===BOOKING_TIMEZONE) return null;
  const instant=new Date(start);
  if (!Number.isFinite(instant.getTime())) return null;
  let value: string | null;
  try {
    const clock=(timeZone:string)=>new Intl.DateTimeFormat('en-GB',{
      timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
    }).format(instant);
    if(clock(zone)===clock(BOOKING_TIMEZONE)) return null;
    value=learnerDateTime(start,zone);
  } catch { return null; }
  return value ? <small className="student-local-time">В вашем часовом поясе: <time dateTime={start}>{value}</time></small> : null;
}
