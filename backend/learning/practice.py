"""Private, versioned practice on the reviewed, bundled question bank."""
from datetime import timedelta

from accounts.models import User
from core.errors import ApiError, not_found
from core.utils import iso
from core.views import StudentAPIView
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from payments.offers import PLUS_PRICE
from payments.preview_sales import accepting, require_sales
from rest_framework.response import Response

from .models import PracticePlan
from .practice_goals import learner_day, revise, snapshot
from .practice_variants import examples
from .study_results import bundled_quiz_revision, bundled_topics


def active(plan, now):
    return bool(plan and any(end and end > now for end in (plan.paid_end, plan.trial_end)))


def has_plus(user):
    return active(PracticePlan.objects.filter(student=user).first(), timezone.now())


def bank():
    return {f'{key}/{slug}': topic for (key, slug), topic in bundled_topics().items() if topic['quiz']}


def exercise(plan, topic, now):
    questions = topic['quiz']
    version = bundled_quiz_revision(questions)
    rows = plan.attempts.filter(topic=plan.topic, version=version).order_by('pk')
    last, first, used = {}, {}, set()
    for row in rows:
        last[row.position] = row
        first.setdefault(row.position, row.outcome)
        if row.example_key:
            used.add(row.example_key)
    due = sorted((r.repeat_at, i) for i, r in last.items() if r.repeat_at)
    fresh = [i for i in range(len(questions)) if i not in first]
    primary = {q['prompt'].casefold().strip() for q in questions}
    alternatives = [(bundled_quiz_revision([q]),q) for q in examples(topic['slug'])
                    if q['prompt'].casefold().strip() not in primary]
    remaining = [(key,q) for key,q in alternatives if key not in used]
    result = {
        'newCorrect': sum(x == 'correct' for x in first.values()), 'seen': len(first),
        'total': len(questions), 'errors': sum(r.outcome == 'wrong' for r in last.values()),
        'skips': sum(r.outcome == 'skipped' for r in last.values()),
        'nextRepeat': iso(due[0][0]) if due and remaining else None,
        'repeatBankExhausted': bool(due and not remaining),
    }
    if due and due[0][0] <= now and remaining:
        index = due[0][1]
        example_key,q = remaining[0]
    elif fresh:
        index = fresh[0]
        example_key,q = None,questions[index]
    else:
        return result
    result['question'] = {'position': index, 'version': version, 'prompt': q['prompt'],
                          'options': q['options'], 'repeat': example_key is not None,
                          'exampleKey': example_key}
    return result


def summary(plan, now):
    from requests_board.access import current
    topics = bank()
    result = {
        'schedule': snapshot(plan,topics,now),
        'salesOpen': accepting('plus'),
        'topics': [{'key': key, 'subject': t['subject'], 'title': t['title']} for key, t in topics.items()],
        'requests': [{'id': item.pk, 'label': item.subject + ' · ' + item.description[:48]}
                     for item in current(plan.student_id, now)],
        'preferred': plan.preferred_request,
        'topic': plan.topic, 'revision': plan.revision, 'active': active(plan, now),
        'trialEnd': iso(plan.trial_end), 'paidEnd': iso(plan.paid_end),
    }
    if plan.pk:
        receipt = plan.receipts.order_by('-revision').first()
        if receipt:
            result['receipt'] = {'id': receipt.pk, 'amount': receipt.amount, 'until': iso(receipt.ends_at)}
    if result['active'] and plan.topic in topics and not result['schedule']['resumeOn']:
        result['practice'] = exercise(plan, topics[plan.topic], now)
    return result


class PracticeView(StudentAPIView):
    def get(self, request):
        if not settings.PLUS_PREVIEW:
            return Response(None)
        plan = PracticePlan.objects.filter(student=request.user).first() or PracticePlan(student=request.user)
        return Response(summary(plan, timezone.now()))

    @transaction.atomic
    def post(self, request):
        if not settings.PLUS_PREVIEW:
            raise not_found('Plus пока недоступен')
        User.objects.select_for_update().get(pk=request.user.pk)
        plan, _ = PracticePlan.objects.select_for_update().get_or_create(student=request.user)
        data = request.data
        if type(data.get('revision')) is not int or data['revision'] != plan.revision:
            raise ApiError('План изменился. Обновите его перед продолжением.', 409, 'practice_stale')
        action = data.get('action')
        now = timezone.now()
        term = timedelta(days=30)
        feedback = None
        if action in ('trial','sandbox'):
            require_sales('plus')
        if action == 'trial':
            if plan.trial_end or active(plan, now):
                raise ApiError('Пробный период недоступен', 409)
            plan.trial_end = now + term
        elif action == 'sandbox':
            if data.get('price') != PLUS_PRICE:
                raise ApiError('Проверьте стоимость Plus', 409)
            from payments.preview_orders import legacy_confirm
            legacy_confirm(plan, request.user, 'plus', now)
            return Response({**summary(plan, now), 'feedback': None})
        elif action == 'prefer':
            from requests_board.access import current
            preferred = data.get('request')
            if not isinstance(preferred, str) or not current(request.user.pk, now).filter(pk=preferred).exists():
                raise ApiError('Выберите действующую заявку')
            plan.preferred_request = preferred
        elif action == 'clear':
            plan.attempts.all().delete()
            plan.topic = ''
            plan.resume_on = None
        elif not active(plan, now):
            raise ApiError('Для персональной подготовки нужен Plus', 403)
        elif action == 'goal':
            revise(plan,data,learner_day(plan.student,now))
        elif action == 'postpone':
            if not plan.topic:
                raise ApiError('Сначала выберите тему')
            plan.resume_on=learner_day(plan.student,now)+timedelta(days=1)
        elif action == 'resume':
            plan.resume_on=None
        elif action == 'choose':
            topic = data.get('topic')
            if not isinstance(topic, str) or topic not in bank():
                raise ApiError('Выберите доступную тему')
            plan.topic = topic
        elif action == 'answer' and plan.topic in bank():
            topic = bank()[plan.topic]
            if plan.resume_on and plan.resume_on>learner_day(plan.student,now):
                raise ApiError('Занятие уже перенесено.', 409, 'practice_stale')
            current = exercise(plan, topic, now).get('question')
            if not current or any(data.get(k) != current[k] for k in ('position', 'version')):
                raise ApiError('Задание изменилось. Обновите план.', 409, 'practice_stale')
            index = current['position']
            example_key = current['exampleKey']
            if data.get('exampleKey') != example_key:
                raise ApiError('Пример изменился. Обновите план.', 409, 'practice_stale')
            q = (next(q for q in examples(topic['slug']) if bundled_quiz_revision([q]) == example_key)
                 if example_key else topic['quiz'][index])
            choice = data.get('choice', -1)
            if choice is not None and (type(choice) is not int or not 0 <= choice < len(q['options'])):
                raise ApiError('Выберите один вариант')
            outcome = 'skipped' if choice is None else 'correct' if choice == q['correct'] else 'wrong'
            plan.attempts.create(topic=plan.topic, version=current['version'], position=index, outcome=outcome, example_key=example_key,
                                 repeat_at=None if outcome == 'correct' else now + timedelta(days=1))
            feedback = {'outcome': outcome, 'explanation': q['explanation'], 'correct': q['options'][q['correct']]}
        else:
            raise ApiError('Проверьте действие')
        plan.revision += 1
        plan.save()
        return Response({**summary(plan, now), 'feedback': feedback})
