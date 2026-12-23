from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from conftest import Api
from tutors.models import Tutor


@pytest.mark.django_db
def test_profile_age_is_only_a_limit_on_observation_not_a_fabricated_conversion(settings):
    settings.PRO_SANDBOX=True
    user=get_user_model().objects.create_user(str(uuid4())+'@example.invalid',role='tutor')
    tutor=Tutor.objects.create(user=user,name='Учебная анкета',status='published')
    api=Api();api.force_authenticate(user=user)
    def metrics():return api.get_ok('/tutor/placement')['pro']
    fresh=metrics()
    assert fresh['profileHistory']['fullMonth'] is False and fresh['profileHistory']['createdAt']
    assert fresh['conversations30d']=={'newDialogs':0,'observedForDay':0,'answeredInDay':0}
    Tutor.objects.filter(pk=tutor.pk).update(created_at=timezone.now()-timedelta(days=31))
    # Match a fresh authenticated HTTP request; the forced DRF test user caches its one-to-one tutor.
    api.force_authenticate(user=get_user_model().objects.get(pk=user.pk))
    mature=metrics()
    assert mature['profileHistory']['fullMonth'] is True and mature['tier']=='free'
    assert mature['conversations30d']==fresh['conversations30d']
