from datetime import timedelta
from io import StringIO
import json

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command,CommandError
from django.utils import timezone
from chats.models import Conversation
from lessons.models import Lesson
from tutors.models import Tutor
from reviews.models import Review
from reviews.services import recalc_rating
from reviews.vote_policy import comparison


@pytest.mark.django_db
def test_legacy_pair_is_one_vote_without_losing_sources_or_using_display_names(settings):
    create=get_user_model().objects.create_user
    a=create('a@example.invalid',role='student');b=create('b@example.invalid',role='student')
    t=Tutor.objects.create(user=create('t@example.invalid',role='tutor'),status='published',rating=4.0,reviews_count=3)
    base=timezone.now()
    def review(student,rating,n,source='lesson',status='published'):
        anchor={'conversation':Conversation.objects.create(student=student,tutor=t)} if source=='chat' else {'lesson':Lesson.objects.create(
            kind='regular',student=student,tutor=t,subject='Тест',start=base+timedelta(days=n),duration_min=45,status='completed')}
        r=Review.objects.create(tutor=t,author_name='Одинаковые имена',text='Старый отзыв '+str(n),reply='Ответ '+str(n),rating=rating,status=status,**anchor)
        Review.objects.filter(pk=r.pk).update(created_at=base+timedelta(minutes=n))
        return r
    old=review(a,5,0);latest=review(a,2,1);other=review(b,5,2,'chat');review(a,1,3,status='rejected')
    before=list(Review.objects.filter(tutor=t).order_by('pk').values())
    c=comparison(t.pk);assert (c.reviews,c.votes,c.old_rating,c.proposed_rating)==(3,2,4.0,3.5)
    def run(*args):
        out=StringIO();call_command('preview_review_votes',*args,stdout=out);return json.loads(out.getvalue())
    settings._LOCAL_AI_PREVIEW=False
    assert run()['duplicateVotes']==1
    with pytest.raises(CommandError):run('--apply-local')
    t.refresh_from_db();assert (t.rating,t.reviews_count)==(4.0,3)
    settings._LOCAL_AI_PREVIEW=True
    assert run('--apply-local')['changed']==1;assert run('--apply-local')['changed']==0
    t.refresh_from_db();assert (t.rating,t.reviews_count)==(3.5,2)
    assert before==list(Review.objects.filter(tutor=t).order_by('pk').values())
    assert old.lesson_id and latest.lesson_id and not other.lesson_id
    from conftest import Api
    public=Api().get_ok(f'/tutors/{t.pk}/reviews')
    by_id={r['id']:r for r in public}
    assert by_id[old.pk]['voteStatus']=='archived' and by_id[old.pk]['reply']==old.reply
    assert by_id[latest.pk]['voteStatus']=='current' and by_id[latest.pk]['source']=='lesson'
    assert by_id[other.pk]['voteStatus']=='current' and by_id[other.pk]['source']=='conversation'
    assert all('studentId' not in r and 'conversationId' not in r for r in public)
    orphan=Review.objects.create(tutor=t,author_name='Одинаковые имена',text='Неизвестный источник',rating=5,status='published')
    assert comparison(t.pk).unlinked==1
    recalc_rating(t);assert (t.rating,t.reviews_count)==(3.5,2)
    assert Review.objects.filter(pk=orphan.pk).exists()
