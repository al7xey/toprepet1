from datetime import timedelta
from uuid import uuid4
import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from conftest import Api
from payments.models import ProAccess
from tutors.models import Tutor
from tutors.pro_material_model import ProMaterialDraft

URL = '/tutor/pro-materials'
FORM = {'requestId':str(uuid4()),'kind':'plan','topic':'Квадратные уравнения','level':'8 класс','goal':'Решить уравнение и проверить корни'}


def tutor_api(name):
    u = get_user_model().objects.create_user(email=f'{name}@example.invalid',role='tutor')
    t = Tutor.objects.create(user=u,name='Учебная анкета',status='published')
    a = Api()
    a.force_authenticate(user=u)
    return a,t


@pytest.mark.django_db
def test_pro_materials_lifecycle_and_privacy(settings):
    settings.PRO_SANDBOX = True
    a,t = tutor_api('materials-owner')
    b,other = tutor_api('materials-other')
    student = Api()
    student.force_authenticate(user=get_user_model().objects.create_user(email='student@example.invalid',role='student'))
    assert a.get_ok(URL) == {'available': True, 'canCreate': False, 'drafts': []}
    a.call('post',URL,FORM,403)
    student.call('get',URL,status=403)
    access = ProAccess.objects.create(tutor=t,trial_until=timezone.now()+timedelta(days=1))
    trial = a.post_ok(URL,FORM,status=201)
    assert FORM['topic'] in trial['body'] and FORM['goal'] in trial['body']
    assert a.post_ok(URL,FORM)==trial
    a.call('post',URL,{**FORM,'topic':'Новая тема'},409)
    assert a.get_ok(URL)['drafts']==[trial]
    assert b.get_ok(URL)['drafts']==[]
    b.call('patch',URL+'/'+trial['id'],{'body':'Попытка чужой записи'},404)
    b.call('delete',URL+'/'+trial['id'],status=404)
    assert t.materials.count()==0
    assert a.get_ok('/tutors/'+t.pk+'/materials')==[]
    saved=a.call('patch',URL+'/'+trial['id'],{'body':'Исправленный план'},200).json()
    assert saved['body']=='Исправленный план'
    access.trial_until = timezone.now()-timedelta(days=1)
    access.save()
    assert a.get_ok(URL) == {'available':True,'canCreate':False,'drafts':[saved]}
    a.call('post',URL,FORM,403)
    a.call('patch',URL+'/'+saved['id'],{'body':'Не должно сохраниться'},403)
    assert a.get_ok(URL)['drafts']==[saved]
    access.paid_until=timezone.now()+timedelta(days=2)
    access.save()
    assert a.get_ok(URL)['canCreate']
    a.call('patch',URL+'/'+saved['id'],{'body':'Обновление после продления'},200)
    settings.PRO_SANDBOX=False
    assert not a.get_ok(URL)['canCreate']
    a.call('post',URL,FORM,403)
    a.call('patch',URL+'/'+saved['id'],{'body':'Нельзя в выключенном режиме'},403)
    a.call('delete',URL+'/'+saved['id'],status=204)
    assert not ProMaterialDraft.objects.exists()


@pytest.mark.django_db
def test_pro_material_formats_and_validation(settings):
    settings.PRO_SANDBOX=True
    a,t=tutor_api('all-formats')
    ProAccess.objects.create(tutor=t,paid_until=timezone.now()+timedelta(days=1))
    results=[a.post_ok(URL,{**FORM,'requestId':str(uuid4()),'kind':kind},status=201) for kind in ('plan','tasks','test','homework','explain','errors')]
    assert len({draft['body'] for draft in results})==6
    assert all(FORM['topic'] in item['body'] and FORM['level'] in item['body'] and FORM['goal'] in item['body'] for item in results)
    for invalid in ({'kind':[]},{'kind':'invalid'},{'topic':' '},{'level':'a'*81},{'goal':'email@example.invalid'}):
        a.call('post',URL,{**FORM,**invalid},400)
    a.call('patch',URL+'/'+results[0]['id'],{'body':'email@example.invalid'},400)
    a.call('patch',URL+'/'+results[0]['id'],{'body':'a'*8001},400)
    assert ProMaterialDraft.objects.count()==6
    for _ in range(44):
        ProMaterialDraft.objects.create(tutor=t,request_key=uuid4(),kind='plan',topic='Черновик',level='8 класс',goal='Упражнение',body='Пример')
    a.call('post',URL,{**FORM,'requestId':str(uuid4())},409)


def test_curated_bank_concrete_keys_and_unknown_topic():
    from tutors.pro_material_bank import QUADRATIC, PERCENT, PAST
    from tutors.pro_materials import template
    from fractions import Fraction
    assert QUADRATIC.examples[0].answer.startswith('x = 2 или 3')
    assert all(x*x-5*x+6==0 for x in (2,3))
    assert QUADRATIC.examples[1].answer.startswith('x = 3')
    assert 3*3-6*3+9==0
    assert 'Нет действительных корней' in QUADRATIC.examples[2].answer and 4*4-4*5<0
    assert 'x = 1/2 или 3' in QUADRATIC.examples[3].answer
    assert all(2*x*x-7*x+3==0 for x in (Fraction(1,2),3))
    assert QUADRATIC.examples[4].answer.startswith('c = 16') and 64-4*16==0
    assert PERCENT.examples[0].answer.startswith('36') and 240*15//100==36
    assert PERCENT.examples[1].answer.startswith('600 ₽') and 800*75//100==600
    assert PERCENT.examples[2].answer.startswith('600 ₽') and 600*120//100==720
    assert PERCENT.examples[3].answer.startswith('25%') and (100-80)*100//80==25
    assert PERCENT.examples[4].answer.startswith('990 ₽') and 1000*110*90//10000==990
    assert [example.answer for example in PAST.examples] == [
        'She visited her grandma yesterday.',
        'We went to the park last Sunday.',
        'He did not watch TV yesterday.',
        'Did they play football last week?',
        'I was at home, and my friends were at school.',
    ]
    for topic, bank in [('Квадратные уравнения',QUADRATIC),('Проценты',PERCENT),('Past Simple',PAST)]:
        for kind in ('plan','tasks','test','homework','explain','errors'):
            body = template(kind,topic,'Уровень','Проверить понимание')
            assert 'Готовый локальный банк' in body
            assert 'Каркас для самостоятельного заполнения' not in body
            assert any(example.question in body and example.answer in body for example in bank.examples)
            if kind=='test':
                assert all(example.question in body and example.answer in body for example in bank.examples)
                assert 'Всего 10 баллов' in body
            if kind=='errors':
                assert bank.error in body and bank.correction in body
    unknown = template('test','Фотосинтез','7 класс','Объяснить процесс')
    assert 'Каркас для самостоятельного заполнения' in unknown
    assert 'Готовый локальный банк' not in unknown
