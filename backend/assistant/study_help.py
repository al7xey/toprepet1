"""Student-initiated help. No message, tutor lookup or AI call is made by a feedback action."""
from django.db import transaction
from rest_framework.response import Response

from core.errors import ApiError
from core.views import APIView
from .views import own_thread,student_user


class HumanHelp(APIView):
    @transaction.atomic
    def post(self,request,thread_id):
        thread=own_thread(student_user(request),thread_id,lock=True)
        data=request.data
        if not isinstance(data,dict) or set(data)!={'action'} or data.get('action') not in ('not_understood','decline'):
            raise ApiError('Выберите действие')
        if thread.human_help!='declined':
            if data['action']=='decline':
                if thread.human_help!='offered': raise ApiError('В этой беседе нет предложения')
                thread.human_help='declined'
            elif thread.messages.filter(role='assistant',payload__study=True).count()>=2:
                thread.human_help='offered'
            thread.save(update_fields=['human_help'])
        return Response({'status':thread.human_help})


class DifficultTopics(APIView):
    def get(self,request):
        from .models import DifficultTopic
        return Response(list(DifficultTopic.objects.filter(student=student_user(request)).values('id','title')[:30]))

    @transaction.atomic
    def post(self,request):
        from django.contrib.auth import get_user_model
        from .models import DifficultTopic
        user=student_user(request)
        data=request.data
        if not isinstance(data,dict) or set(data)!={'title'} or not isinstance(data.get('title'),str):
            raise ApiError('Введите название темы')
        title=' '.join(data['title'].split())
        if not 1<=len(title)<=100:
            raise ApiError('Название темы: от 1 до 100 символов')
        # Serialize the per-student cap as well as same-label simultaneous saves.
        get_user_model().objects.select_for_update().only('pk').get(pk=user.pk)
        owned=DifficultTopic.objects.filter(student=user)
        row=owned.filter(normalized=title.casefold()).first()
        if not row:
            if owned.count()>=30: raise ApiError('Уже сохранено 30 тем. Удалите ненужную тему.',409)
            row=DifficultTopic.objects.create(student=user,title=title,normalized=title.casefold())
            return Response({'id':row.id,'title':row.title},status=201)
        return Response({'id':row.id,'title':row.title})


class DifficultTopicItem(APIView):
    def delete(self,request,topic_id):
        from core.errors import not_found
        from .models import DifficultTopic
        count,_=DifficultTopic.objects.filter(pk=topic_id,student=student_user(request)).delete()
        if not count: raise not_found('Тема не найдена')
        return Response(status=204)
