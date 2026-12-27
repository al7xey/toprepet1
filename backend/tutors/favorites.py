from django.db.models import Exists, OuterRef
from rest_framework.response import Response

from core.errors import not_found
from core.views import StudentAPIView
from .models import SavedTutor, TutorDocument
from .placement import visible_tutors
from .serializers import tutor_json


class FavoriteTutorsView(StudentAPIView):
    def get(self, request):
        tutors = visible_tutors().filter(bookmarks__student=request.user).annotate(
            documents_verified=Exists(TutorDocument.objects.filter(tutor_id=OuterRef('pk'), status='approved'))
        ).order_by('-bookmarks__created_at', 'pk')
        return Response([tutor_json(tutor) for tutor in tutors], headers={'Cache-Control': 'private, no-store'})


class FavoriteTutorView(StudentAPIView):
    def put(self, request, tutor_id):
        tutor = visible_tutors().filter(pk=tutor_id).exclude(user=request.user).first()
        if tutor is None:
            raise not_found('Анкета недоступна')
        SavedTutor.objects.get_or_create(student=request.user, tutor=tutor)
        return Response(status=204)

    def delete(self, request, tutor_id):
        # Idempotent, including after unpublication; no tutor/account existence oracle.
        SavedTutor.objects.filter(student=request.user, tutor_id=tutor_id).delete()
        return Response(status=204)
