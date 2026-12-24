from uuid import UUID
from django.db import IntegrityError,transaction
from rest_framework.response import Response
from core.errors import ApiError
from core.perm import require_role
from core.views import APIView
from core.utils import iso
from accounts.models import User
from .models import StudyAttemptRecord


def begin(student,key,subject,slug,bundled,revision,wrong):
    if key is None:return None,None
    try:key=UUID(str(key))
    except ValueError:raise ApiError('Неверный номер попытки') from None
    User.objects.select_for_update().get(pk=student.pk)
    saved=StudyAttemptRecord.objects.filter(attempt=key).first()
    if saved and saved.student_id!=student.pk:raise ApiError('Попытка недоступна для сохранения',409)
    if saved and (saved.subject_key,saved.slug,saved.bundled,saved.revision,saved.wrong_positions)!=(subject,slug,bundled,revision,wrong):
        raise ApiError('Эта попытка уже была сохранена с другим результатом',409)
    return key,saved


def preserve(row,key,revision,wrong):
    if key is not None:
        try:
            with transaction.atomic():
                StudyAttemptRecord.objects.create(student_id=row.student_id,attempt=key,subject_key=row.subject_key,slug=row.slug,
                    bundled=row.bundled,subject=row.subject,title=row.title,revision=revision,score=row.score,total=row.total,
                    checked_at=row.checked_at,wrong_positions=wrong)
        except IntegrityError:
            if StudyAttemptRecord.objects.filter(attempt=key).exists():raise ApiError('Попытка уже сохранена',409) from None
            raise


class AttemptHistoryView(APIView):
    def get(self,request):
        student=require_role(request,'student')
        try:
            page=int(request.query_params.get('page','1'))
            if not 1<=page<=100000:raise ValueError
        except ValueError:raise ApiError('Неверный номер страницы') from None
        offset=(page-1)*15
        rows=list(StudyAttemptRecord.objects.filter(student=student)[offset:offset+16])
        return Response({'hasNext':len(rows)>15,'items':[{
            'id':str(r.pk),'subject':r.subject,'title':r.title,'score':r.score,'total':r.total,'checkedAt':iso(r.checked_at),
            'wrongPositions':r.wrong_positions,'revision':r.revision or None} for r in rows[:15]]})
