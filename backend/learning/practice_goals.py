"""Private planning preferences; a time budget is declared by the learner, not inferred mastery."""
from datetime import date
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from core.errors import ApiError
from .models import StudyResult


def learner_day(student,now):
    try:zone=ZoneInfo(student.timezone)
    except (ZoneInfoNotFoundError,ValueError,TypeError):zone=ZoneInfo('Europe/Moscow')
    return now.astimezone(zone).date()


def revise(plan,data,today):
    goal=data.get('goal')
    if not isinstance(goal,str) or not 1<=len(goal.strip())<=160:
        raise ApiError('Опишите цель: от 1 до 160 символов')
    try:target=date.fromisoformat(data.get('target',''))
    except (ValueError,TypeError):raise ApiError('Укажите дату цели') from None
    if target<today:raise ApiError('Дата цели уже прошла')
    minutes=data.get('minutes')
    if type(minutes) is not int or not 5<=minutes<=240:raise ApiError('Выберите от 5 до 240 минут в день')
    plan.goal=goal.strip()
    plan.target_on=target
    plan.daily_minutes=minutes


def snapshot(plan,topics,now):
    day=learner_day(plan.student,now)
    rows={}
    if plan.pk:
        from .study_results import bundled_quiz_revision
        versions={}
        for key,version,_index,outcome,extra in plan.attempts.order_by('pk').values_list('topic','version','position','outcome','example_key'):
            if key not in topics:continue
            if key not in versions:versions[key]=bundled_quiz_revision(topics[key]['quiz'])
            if version!=versions[key]:continue
            entry=rows.setdefault(key,{'topic':key,'title':topics[key]['title'],'subject':topics[key]['subject'],
                                      'fresh':0,'newCorrect':0,'errors':0,'skips':0,'repeats':0,'repeatCorrect':0})
            if extra:
                entry['repeats']+=1
                entry['repeatCorrect']+=outcome=='correct'
            else:
                entry['fresh']+=1
                entry['newCorrect']+=outcome=='correct'
                entry['errors']+=outcome=='wrong'
                entry['skips']+=outcome=='skipped'
    baseline=StudyResult.objects.filter(student_id=plan.student_id,bundled=True,subject_key=plan.topic.partition('/')[0],
        slug=plan.topic.partition('/')[2]).first() if plan.topic else None
    return {'today':str(day),'goal':plan.goal,'target':plan.target_on and str(plan.target_on),'minutes':plan.daily_minutes,
            'resumeOn':str(plan.resume_on) if plan.resume_on and plan.resume_on>day else None,
            'progress':list(rows.values()),'baseline':{'score':baseline.score,'total':baseline.total} if baseline else None}
