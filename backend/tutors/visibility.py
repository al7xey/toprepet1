from django.db import transaction
from rest_framework import serializers
from rest_framework.response import Response

from core.audit import record
from core.perm import my_tutor
from core.views import TutorAPIView
from .models import Tutor
from .placement import can_receive_new_contacts


class VisibilityIn(serializers.Serializer):
    paused = serializers.BooleanField()


class MyTutorVisibilityView(TutorAPIView):
    @transaction.atomic
    def put(self, request):
        payload = VisibilityIn(data=request.data)
        payload.is_valid(raise_exception=True)
        tutor = Tutor.objects.select_for_update().get(pk=my_tutor(request).pk)
        paused = payload.validated_data['paused']
        if tutor.owner_paused != paused:
            tutor.owner_paused = paused
            tutor.save(update_fields=['owner_paused'])
            if not paused:
                from payments.models import ProAccess
                ProAccess.objects.filter(tutor=tutor, return_on__isnull=False).update(
                    return_on=None, return_notified_at=None)
            record(request.user, 'tutor.owner_visibility', tutor.pk, 'paused' if paused else 'resumed')
        return Response({'paused': paused, 'visible': can_receive_new_contacts(tutor)})
