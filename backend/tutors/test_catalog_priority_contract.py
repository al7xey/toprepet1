from datetime import timedelta
from django.contrib.auth import get_user_model
from django.utils import timezone
import pytest
from conftest import Api
from payments.models import ProAccess
from tutors.models import Tutor

@pytest.mark.django_db
def test_recommendation_filters_before_pro_tier_and_price_sort_only_breaks_ties_by_tier(settings):
    settings.PRO_SANDBOX=True;settings.DIRECT_LESSON_PAYMENTS=True
    def create(code,price,subject,tier,rating):
        user=get_user_model().objects.create_user(code+'@example.invalid',role='tutor')
        t=Tutor.objects.create(user=user,name=code,subjects=[subject],status='published',price=price,rating=rating,durations=[60],experience='1 год' if code=='paid' else '10 лет')
        if tier:ProAccess.objects.create(tutor=t,**{tier:timezone.now()+timedelta(days=2)})
        return t.pk
    paid=create('paid',700,'Физика','paid_until',4.2)
    trial=create('trial',700,'Физика','trial_until',4.8)
    free=create('free',500,'Физика',None,5)
    create('unmatched',300,'Химия','paid_until',5)
    create('over-budget',750,'Физика','paid_until',5)
    def rows(sort):
        items=Api().get_ok('/tutors',{'subject':'Физика','priceMax':700,'sort':sort})
        assert items['total']==3
        return [t['id'] for t in items['items']]
    assert rows('recommended')==[paid,trial,free]
    assert rows('price_asc')==[free,paid,trial]
    assert rows('price_desc')==[paid,trial,free]
