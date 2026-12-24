"""Bilateral agreement on a current public-calendar slot; proposing never reserves a lesson."""
from datetime import timedelta
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.response import Response
from core.errors import ApiError,forbidden,not_found
from core.perm import require_role
from core.utils import iso
from core.views import APIView
from lessons.services import _book_for_student,round_half_up
from services.slots import slots_for
from tutors.models import Tutor
from tutors.placement import contactable_tutors
from .models import ChatAppointment,Conversation
from .service import has_started,system_message
from .views import mine


def options(chat,actor):
    tutor=chat.tutor
    if chat.blocked or not chat.student.is_active or (actor.pk!=chat.student_id and not has_started(chat)) or not contactable_tutors(chat.student).filter(pk=tutor.pk).exists():
        return None
    return {'subjects':tutor.subjects,'durations':tutor.durations or [60],
        'formats':(['online','in_person'] if tutor.lesson_format in ('both','') else [tutor.lesson_format] if tutor.lesson_format in ('online','in_person') else []),
        'rate':tutor.student_price,'timezone':tutor.timezone}


def announce(chat,actor,text):
    system_message(chat.tutor,chat.student,text)
    field='unread_tutor' if actor.pk==chat.student_id else 'unread_student'
    Conversation.objects.filter(pk=chat.pk).update(**{field:F(field)+1})


def item(row,actor):
    if not row:return None
    return {'revision':row.revision,'mine':row.proposer_id==actor.pk,'status':row.status,'subject':row.subject,
            'start':iso(row.start),'minutes':row.duration,'format':row.format,'price':row.price,'lesson':row.lesson_id}


def boundary(user,request,ref):
    if not settings.DIRECT_LESSON_PAYMENTS:raise not_found('Предложение недоступно')
    require_role(request,'student','tutor')
    chat=mine(user,ref)
    if user.active_role=='tutor' and not has_started(chat):raise not_found('Диалог не найден')
    return chat


def quote(now,chat,setup,payload):
    dur=payload.get('minutes');subject=payload.get('subject');kind=payload.get('format')
    try:start=parse_datetime(payload.get('start',''))
    except (TypeError,ValueError):start=None
    if not start or timezone.is_naive(start) or start.second or start.microsecond or start>now+timedelta(days=91):
        raise ApiError('Выберите время из календаря')
    if type(dur) is not int or dur not in setup['durations'] or subject not in setup['subjects'] or kind not in setup['formats']:
        raise ApiError('Проверьте предмет, длительность и формат',409,'offer_changed')
    price=round_half_up(setup['rate']*dur/60)
    if type(payload.get('price')) is not int or payload['price']!=price:
        raise ApiError('Цена изменилась. Проверьте новую сумму и отправьте предложение заново.',409,'price_changed')
    if not any(s['available'] and s['start']==start for s in slots_for(chat.tutor,start,1,duration_min=dur)):
        raise ApiError('Это время недоступно. Выберите другое свободное время.',409,'slot_taken')
    return start,dur,subject,kind,price


class ChatAppointmentView(APIView):
    def get(self,request,conversation_id):
        actor=request.user
        chat=boundary(actor,request,conversation_id)
        row=ChatAppointment.objects.filter(conversation=chat).first()
        setup=options(chat,actor)
        result={'offer':item(row,actor),'options':setup}
        if setup and 'minutes' in request.query_params:
            try:
                dur=int(request.query_params['minutes'])
                week=int(request.query_params.get('week',0))
                if dur not in setup['durations'] or not 0<=week<=12:raise ValueError
            except ValueError:raise ApiError('Проверьте длительность и неделю') from None
            begin=timezone.now()+timedelta(weeks=week)
            result['slots']=[iso(s['start']) for s in slots_for(chat.tutor,begin,7,duration_min=dur) if s['available']]
        return Response(result)

    @transaction.atomic
    def post(self,request,conversation_id):
        actor=request.user
        chat=boundary(actor,request,conversation_id)
        # Same lock order as ordinary checkout: student, tutor, then conversation.
        get_user_model().objects.select_for_update(no_key=True).get(pk=chat.student_id)
        Tutor.objects.select_for_update(no_key=True).get(pk=chat.tutor_id)
        chat=mine(actor,conversation_id,lock=True)
        if chat.blocked:raise forbidden('Диалог заблокирован')
        row=ChatAppointment.objects.select_for_update().filter(conversation=chat).first()
        data=request.data
        revision=data.get('revision')
        if type(revision) is not int or revision!=(row.revision if row else 0):
            raise ApiError('Предложение обновилось. Проверьте новый вариант.',409,'offer_changed')
        action=data.get('action')
        if action in ('accept','decline') and row and row.proposer_id==actor.pk:
            raise forbidden('Ответить может только получатель')
        if action=='accept' and row and row.status=='accepted':
            return Response({'offer':item(row,actor),'options':options(chat,actor)})
        if action=='decline' and row and row.status=='declined':
            return Response({'offer':item(row,actor),'options':options(chat,actor)})
        if action in ('decline','accept') and (not row or row.status!='pending'):
            raise ApiError('Нет действующего предложения',409)
        if action=='decline':
            row.status='declined';row.save(update_fields=['status'])
            announce(chat,actor,'Предложение времени отклонено.')
        else:
            setup=options(chat,actor)
            if not setup:raise ApiError('Новая запись недоступна. Занятие можно обсудить в переписке.',409)
            if action=='propose':
                start,dur,subject,fmt,price=quote(timezone.now(),chat,setup,data)
                row=row or ChatAppointment(conversation=chat)
                row.revision=revision+1;row.status='pending';row.proposer=actor;row.start=start;row.subject=subject
                row.duration=dur;row.format=fmt;row.price=price;row.lesson=None;row.save()
                announce(chat,actor,'Предложено новое время занятия.')
            elif action=='accept':
                quote(timezone.now(),chat,setup,{'start':iso(row.start),'minutes':row.duration,'subject':row.subject,'format':row.format,'price':row.price})
                booking={'tutorId':chat.tutor_id,'kind':'regular','subject':row.subject,'start':row.start,
                         'durationMin':row.duration,'expectedPrice':row.price,'agreedFormat':row.format}
                # A tutor cannot override overlap on a student's other private appointments.
                try:lesson=_book_for_student(chat.student,booking,'chat-time:'+chat.pk+':'+str(revision))
                except ApiError as error:
                    if error.code=='student_overlap' and actor.active_role=='tutor':
                        raise ApiError('Не удалось согласовать это время. Предложите другой вариант.',409,'slot_taken') from None
                    raise
                row.status='accepted';row.lesson=lesson;row.save(update_fields=['status','lesson'])
            else:raise ApiError('Неизвестное действие')
        return Response({'offer':item(row,actor),'options':options(chat,actor)})
