"""Rehearse upgrading a synthetic pre-subscription database. Never accepts a database path."""
import os
import sys
from secrets import token_urlsafe
import tempfile
from datetime import timedelta
from pathlib import Path

def run():
    from django.conf import settings
    from django.core.management import call_command
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor
    from django.utils import timezone
    from django.contrib.auth.hashers import make_password
    from rest_framework.test import APIClient
    from io import StringIO
    assert settings._LOCAL_AI_PREVIEW and settings.PRO_SANDBOX and settings.PLUS_PREVIEW
    predecessor=[('payments','0003_placementorder'),('learning','0006_bundled_study_result_variant'),('accounts','0004_mailbox_proof')]
    executor=MigrationExecutor(connection);executor.migrate(predecessor)
    older=executor.loader.project_state(predecessor).apps
    generated_password=token_urlsafe(32)
    old_user=older.get_model('accounts','User').objects.create(email='historic@example.invalid',role='student',name='Исторический ученик',password=make_password(generated_password),email_verified=True)
    tutor=older.get_model('tutors','Tutor').objects.create(user_id=old_user.pk,status='published',name='Исторический преподаватель',subjects=['Физика'],price=500,durations=[60])
    now=timezone.now()
    placement=older.get_model('tutors','TutorPlacement').objects.create(tutor_id=tutor.pk,trial_started_at=now-timedelta(days=80),trial_ends_at=now-timedelta(days=50))
    historic=older.get_model('payments','PlacementOrder').objects.create(placement_id=placement.pk,amount_rub=490,status='confirmed',resolved_at=now-timedelta(days=10))
    call_command('migrate',interactive=False,stdout=StringIO())
    from accounts.models import User
    from learning.models import PracticePlan
    from payments.models import PlacementOrder,ProAccess,PreviewSubscriptionOrder
    legacy=User.objects.get(pk=old_user.pk)
    assert not ProAccess.objects.filter(tutor_id=tutor.pk).exists() and not PracticePlan.objects.filter(student=legacy).exists()
    student,teacher=APIClient(HTTP_ORIGIN='http://localhost:5173'),APIClient(HTTP_ORIGIN='http://localhost:5173')
    for client in (student,teacher):
        assert client.post('/auth/login',{'email':legacy.email,'password':generated_password},format='json').status_code==200
    assert teacher.post('/auth/role',{'role':'tutor'},format='json').status_code==200
    def trial(client,url):
        details=client.get('/tutor/placement' if url=='/tutor/pro' else url)
        assert details.status_code==200,(url,details.status_code)
        rev=(details.json()['pro'] if url=='/tutor/pro' else details.json())['revision']
        return client.post(url,{'action':'trial','revision':rev},format='json').status_code
    assert trial(student,'/me/practice')==200
    assert not ProAccess.objects.filter(tutor_id=tutor.pk,trial_until__isnull=False).exists()
    assert trial(teacher,'/tutor/pro')==200
    def snapshot():
        return (PracticePlan.objects.get(student=legacy).trial_end,ProAccess.objects.get(tutor_id=tutor.pk).trial_until,
                PlacementOrder.objects.get(pk=historic.pk).status,PreviewSubscriptionOrder.objects.count())
    first=snapshot();assert all(first[:2]) and first[2:]==('confirmed',0)
    assert trial(student,'/me/practice')==409 and trial(teacher,'/tutor/pro')==409
    call_command('migrate',interactive=False,stdout=StringIO());assert snapshot()==first
    print('Pre-subscription schema → current → repeat: one independent trial of each product; former order preserved, no payment.')

def main():
    backend=Path(__file__).resolve().parents[1]
    if (backend/'.env').exists():
        raise SystemExit('Use a clean checkout without backend/.env')
    sys.path.insert(0,str(backend))
    with tempfile.TemporaryDirectory(prefix='toprepet-migration-rehearsal-') as stage:
        old=os.getcwd()
        try:
            os.chdir(stage)
            env={'PATH':os.environ.get('PATH',''),'HOME':stage,'DJANGO_SETTINGS_MODULE':'config.settings','DEBUG':'1','TOPREPET_LOCAL_AI_PREVIEW':'1','DATABASE_URL':'sqlite:///toprepet-local-preview.sqlite3','ALLOWED_HOSTS':'testserver','ALLOWED_ORIGINS':'http://localhost:5173','EMAIL_URL':'','ASSISTANT_DAILY_PROVIDER_CALLS':'0'}
            os.environ.clear();os.environ.update(env)
            import django
            django.setup()
            run()
        finally:
            os.chdir(old)


if __name__ == '__main__':
    main()
