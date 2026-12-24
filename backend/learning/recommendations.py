from rest_framework.response import Response
from core.views import APIView,PublicAPIView
from core.errors import ApiError,not_found
from core.perm import my_tutor
from tutors.placement import visible_tutors
from .models import StudyRecommendation
from .study_results import bundled_topics
from .topics import published_topics


def available(subject,slug,bundled):
    if bundled:
        return bool(bundled_topics().get((subject,slug),{}).get('quiz'))
    return bool(published_topics().filter(subject_key=subject,slug=slug).values_list('quiz',flat=True).first())


class ShareTest(APIView):
    def post(self,request,subject_key,slug):
        tutor=my_tutor(request)
        if not visible_tutors().filter(pk=tutor.pk).exists():
            raise ApiError('Для рекомендации нужна открытая анкета',409)
        data=request.data
        if set(data)!={'bundled'} or type(data['bundled']) is not bool:
            raise ApiError('Укажите вариант опубликованного теста')
        bundled=data['bundled']
        if not available(subject_key,slug,bundled):raise not_found('Тест не найден')
        ref,_=StudyRecommendation.objects.get_or_create(tutor=tutor,subject_key=subject_key,slug=slug,bundled=bundled)
        return Response({'id':ref.pk})


class RecommendedBy(PublicAPIView):
    def get(self,request,subject_key,slug,ref):
        bundled=request.query_params.get('variant')=='library'
        row=StudyRecommendation.objects.filter(pk=ref,subject_key=subject_key,slug=slug,bundled=bundled).values('tutor_id').first()
        tutor=(visible_tutors().filter(pk=row['tutor_id']).only('name').first() if row and available(subject_key,slug,bundled) else None)
        if not tutor:raise not_found('Рекомендация недоступна')
        return Response({'id':tutor.pk,'name':tutor.name})
