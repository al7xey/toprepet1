from datetime import timedelta
from django.utils import timezone
from rest_framework.response import Response
from core.perm import my_tutor
from core.utils import iso
from core.views import TutorAPIView
from .catalog_outcomes import tutor_counts


def numbers(tutor,now):
    return {'conversations30d':tutor_counts(tutor,now),'profileHistory':{'createdAt':iso(tutor.created_at),
            'fullMonth':tutor.created_at<=now-timedelta(days=30)}}


class ProfileStatsView(TutorAPIView):
    def get(self,request):
        return Response(numbers(my_tutor(request),timezone.now()))
