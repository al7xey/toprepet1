import pytest
from django.contrib.auth import get_user_model
from conftest import Api
from tutors.models import Tutor


@pytest.mark.django_db
def test_duration_format_and_budget_before_sort_and_paging(settings):
    settings.DIRECT_LESSON_PAYMENTS=True
    for i,(duration,rate,mode) in enumerate([([45],1200,'online'),([60],1100,'online'),([45,60],1201,'both'),([45],1100,'in_person'),([],300,'online')]):
        owner=get_user_model().objects.create_user(f't{i}@example.invalid',role='tutor')
        Tutor.objects.create(user=owner,name='Учитель '+str(i),subjects=['Физика'],status='published',durations=duration,price=rate,lesson_format=mode)
    api=Api();filters={'durationMin':45,'lessonFormat':'online','lessonBudgetMax':900,'sort':'price_asc','limit':1}
    result=api.get_ok('/tutors',filters)
    assert result['total']==1 and result['nextCursor'] is None and [x['name'] for x in result['items']]==['Учитель 0']
    assert api.get_ok('/tutors',{**filters,'durationMin':60})['total']==0
    assert api.get_ok('/tutors',{**filters,'lessonBudgetMax':901})['total']==2
    assert api.call('get','/tutors',{'lessonBudgetMax':900}).status_code==400
    assert api.call('get','/tutors',{'lessonFormat':'unknown'}).status_code==400
