import json
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from reviews.models import Review
from reviews.vote_policy import comparison
from tutors.models import Tutor

class Command(BaseCommand):
    help = 'Compare stored ratings and one chronological vote per author; never changes source reviews.'
    def add_arguments(self, parser):
        parser.add_argument('--apply-local',action='store_true',help='Apply to a disposable local sandbox only')
    def handle(self,*args,**options):
        if options['apply_local'] and not settings._LOCAL_AI_PREVIEW:
            raise CommandError('Массовое применение разрешено только в отдельном локальном стенде.')
        result={'mode':'local' if options['apply_local'] else 'dry-run','tutors':0,'changed':0,'sourceReviews':0,'votes':0,'unlinked':0,'duplicateVotes':0}
        ids=(Review.objects.filter(status='published').values_list('tutor_id',flat=True).order_by('tutor_id').distinct())
        for tutor_id in ids.iterator(chunk_size=256):
            with transaction.atomic():
                query=Tutor.objects.select_for_update() if options['apply_local'] else Tutor.objects
                tutor=query.get(pk=tutor_id)
                c=comparison(tutor_id);result['tutors']+=1
                result['sourceReviews']+=c.reviews;result['votes']+=c.votes;result['unlinked']+=c.unlinked
                result['duplicateVotes']+=c.reviews-c.votes-c.unlinked
                if (tutor.reviews_count,tutor.rating)!=(c.votes,c.proposed_rating):
                    result['changed']+=1
                    if options['apply_local']:
                        tutor.reviews_count,tutor.rating=c.votes,c.proposed_rating
                        tutor.save(update_fields=['reviews_count','rating'])
        self.stdout.write(json.dumps(result,ensure_ascii=False))
