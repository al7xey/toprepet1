from django.conf import settings
import os

from django.contrib.postgres.expressions import ArraySubquery
from django.db import connection, transaction
from django.db.models import BooleanField, Case, Count, Exists, F, Func, OuterRef, Q, CharField, IntegerField, TextField, Value, When, Window
from django.db.models.functions import Cast, Concat, Replace
from core.expressions import UnicodeLower, JsonText, ArraySubjectMatches, ArrayIncludes
from django.utils import timezone
from rest_framework.response import Response
from core.views import TutorAPIView as APIView, PublicAPIView

from core.errors import ApiError, not_found
from core.perm import my_tutor
from core.utils import parse_iso
from learning.models import ReadyStatus
from learning.topics import keys_belonging_to_subjects, published_topics
from notifications.service import notify_admins
from services.contacts import CONTACTS_MESSAGE, has_contacts
from services.images import save_photo
from services.slots import slots_for

from .catalog_constraints import CatalogQuery, constrain
from .models import ScheduleException, Tutor, TutorDocument
from .serializers import (ExceptionIn, ProfilePatchIn, WeekIn, document_json, exception_json, profile_json, slot_json, tutor_json)
from .services import EMPTY_WEEK
from .versions import capture, apply, editing
from .models import ProfileVersion
from .placement import contactable_tutors, readable_tutors, start_trial, visible_tutors


def norm(value: str) -> str:
    return value.strip().casefold().replace('ё', 'е')


def visible_tutor(request, tutor_id: str) -> Tutor:
    tutor = Tutor.objects.filter(id=tutor_id).first()
    user = getattr(request, 'user', None)
    own = bool(tutor and user and user.is_authenticated and user.is_active and (
        user.active_role == 'admin' or (user.active_role == 'tutor' and tutor.user_id == user.pk)
    ))
    if not tutor or (not own and not readable_tutors().filter(pk=tutor.pk).exists()):
        raise not_found('Анкета не найдена')
    return tutor


class TutorListView(PublicAPIView):
    def get(self, request):
        parsed = CatalogQuery(data=request.query_params)
        parsed.is_valid(raise_exception=True)
        q = parsed.validated_data
        tokens = list(dict.fromkeys(norm(q['query']).split()))
        if len(tokens) > 12:
            raise ApiError('Введите не больше 12 слов для поиска')
        query = ' '.join(norm(q['query']).split())
        subjects = q.get('subjects') or ([q['subject']] if q.get('subject') else [])
        price_max, price_min = q.get('priceMax'), q.get('priceMin')
        limit, start = q['limit'], q['cursor']
        items = visible_tutors().annotate(
            documents_verified=Exists(TutorDocument.objects.filter(tutor_id=OuterRef('pk'), status='approved')),
            student_amount=F('price') if settings.DIRECT_LESSON_PAYMENTS else Cast((Cast('price', output_field=IntegerField()) * 11 + 5) / 10, output_field=IntegerField()),
        )
        items = constrain(items,q)
        if subjects:
            if connection.vendor == 'postgresql':
                # Tutor subjects are JSON arrays of strings. Match stored names that
                # are nonempty prefixes of the requested names, as on SQLite.
                prefixes = sorted({subject[:size] for subject in subjects for size in range(1, len(subject) + 1)})
                matches = Q(subjects__has_any_keys=prefixes) | Q(help_topics__has_any_keys=subjects)
            else:
                matches = Q()
                for subject in subjects:
                    matches |= Q(ArraySubjectMatches(F('subjects'), Value(subject))) | Q(ArrayIncludes(F('help_topics'), Value(subject)))
            items = items.filter(matches)
        if price_max is not None:
            items = items.filter(student_amount__lte=price_max)
        if price_min is not None:
            items = items.filter(student_amount__gte=price_min)
        if q.get('readyNow'):
            items = items.filter(pk__in=ReadyStatus.objects.filter(until__gt=timezone.now()).values('tutor_id'))
        if q.get('hasIntro'):
            items = items.filter(intro_minutes__gt=0)
        if tokens:
            items = items.alias(search_text=Replace(UnicodeLower(Concat('name', Value(' '), 'headline', Value(' '), 'card_subjects', Value(' '), JsonText('help_topics', output_field=CharField()), Value(' '), 'intro', output_field=CharField())), Value('ё'), Value('е')))
            topics = published_topics().alias(
                topic_text=Replace(UnicodeLower(Concat('material__subject', Value(' '), 'material__title')), Value('ё'), Value('е')),
            )

            def search_matches(term):
                matching_topics = topics.filter(topic_text__contains=term)
                if connection.vendor == 'postgresql':
                    # Compute matching addresses once in the query's snapshot, not per tutor.
                    # Published topic keys remain query parameters/ORM expressions; there is no cache.
                    addresses = matching_topics.order_by().annotate(
                        address=Concat('subject_key', Value('/'), 'slug', output_field=TextField()),
                    ).values('address')
                    linked_topic = Func(F('study_topic_keys'), ArraySubquery(addresses),
                                        function='jsonb_exists_any', output_field=BooleanField())
                else:
                    linked_topic = Exists(matching_topics.filter(ArrayIncludes(
                        OuterRef('study_topic_keys'), Concat('subject_key', Value('/'), 'slug', output_field=CharField()),
                    )))
                return Q(search_text__contains=term) | Q(linked_topic)

            for token in tokens:
                items = items.filter(search_matches(token))
            items = items.alias(phrase_rank=Case(
                When(search_matches(query), then=Value(0)),
                default=Value(1),
            ))
        priority = []
        if settings.PRO_SANDBOX:
            now = timezone.now()
            items = items.alias(pro_rank=Case(
                When(pro_access__paid_until__gt=now, then=Value(0)),
                When(pro_access__trial_until__gt=now, then=Value(1)),
                default=Value(2),
            ))
            priority = ['pro_rank']
        sort = q.get('sort')
        if sort in ('price_asc', 'price_desc'):
            items = items.order_by('price' if sort == 'price_asc' else '-price', *priority, 'sort_order', 'pk')
        else:
            items = items.order_by(*priority, *(['phrase_rank'] if tokens else []), *([F('rating').desc(nulls_last=True), '-reviews_count'] if priority else []), 'sort_order', 'created_at', 'pk')
        if (tokens or subjects) and connection.vendor == 'postgresql':
            page = list(items.annotate(catalog_total=Window(Count('*')))[start:start + limit])
            # An out-of-range nonzero cursor still returns the true total.
            total = page[0].catalog_total if page else (items.count() if start else 0)
        else:
            total = items.count()
            page = items[start:start + limit]
        return Response({'items': [tutor_json(t) for t in page], 'total': total, 'nextCursor': str(start + limit) if start + limit < total else None})


class TutorDetailView(PublicAPIView):
    def get(self, request, tutor_id):
        tutor = visible_tutor(request, tutor_id)
        data = tutor_json(tutor)
        if settings.PRO_SANDBOX:
            data['canContact'] = contactable_tutors(request.user).filter(pk=tutor.pk).exists()
        return Response(data)


class TutorSlotsView(PublicAPIView):
    def get(self, request, tutor_id):
        tutor = visible_tutor(request, tutor_id)
        try:
            start = parse_iso(request.query_params['from']) if request.query_params.get('from') else timezone.now()
            days = max(1, min(int(request.query_params.get('days', 7)), 60))
            duration = int(request.query_params.get('durationMin', 60))
            if not 1 <= duration <= 240:
                raise ValueError('duration')
        except (ValueError, KeyError):
            raise ApiError('Неверные параметры') from None
        from .calendar_terms import offers_duration
        if not offers_duration(request, tutor, duration):
            return Response([])
        return Response([slot_json(s) for s in slots_for(tutor, start, days, duration_min=duration)])


class MyProfileView(APIView):
    def get(self, request):
        return Response(profile_json(my_tutor(request)))

    @transaction.atomic
    def patch(self, request):
        tutor = Tutor.objects.select_for_update().get(pk=my_tutor(request).pk)
        live = capture(tutor)
        tutor = editing(tutor)
        editable_before = capture(tutor)
        data = ProfilePatchIn(data=request.data)
        data.is_valid(raise_exception=True)
        v = data.validated_data
        # A no-op save from the wizard must not invalidate an already reviewed profile.
        review_fields = ('name', 'headline', 'intro', 'approach', 'experience', 'achievements', 'subjects', 'photo', 'price', 'durations', 'lesson_format')
        previous = tuple(getattr(tutor, key) for key in review_fields)
        for key in ('headline', 'about', 'approach'):
            if key in v and has_contacts(v[key]):
                raise ApiError(CONTACTS_MESSAGE)
        if 'name' in v:
            if not v['name'].strip():
                raise ApiError('Укажите имя')
            tutor.name = v['name'].strip()
        mapping = {'headline': 'headline', 'about': 'intro', 'approach': 'approach', 'experience': 'experience', 'price': 'price', 'introMinutes': 'intro_minutes', 'levels': 'levels', 'durations': 'durations', 'lessonFormat': 'lesson_format', 'education': 'achievements'}
        for key, attr in mapping.items():
            if key in v:
                setattr(tutor, attr, v[key])
        old_subjects = set(tutor.subjects)
        if 'subjects' in v:
            tutor.subjects = v['subjects']
            legacy_titles = [title for title in tutor.help_topics if title not in old_subjects]
            tutor.help_topics = list(dict.fromkeys([*tutor.subjects, *legacy_titles]))
            tutor.card_subjects = ' / '.join(tutor.subjects)
        if 'studyTopicKeys' in v:
            keys = list(dict.fromkeys(v['studyTopicKeys']))
            allowed = keys_belonging_to_subjects(keys, tutor.subjects, published_only=True)
            if keys != allowed:
                raise ApiError('Выберите опубликованные темы по своим предметам')
            tutor.study_topic_keys = keys
        elif old_subjects - set(tutor.subjects):
            tutor.study_topic_keys = keys_belonging_to_subjects(
                tutor.study_topic_keys, tutor.subjects, published_only=False
            )
        if 'photo' in v and (v['photo'] or '') != tutor.photo:
            tutor.photo = v['photo'] or ''
            tutor.photo_srcset = ''
        changed = tuple(getattr(tutor, key) for key in review_fields) != previous
        if settings.PRO_SANDBOX and tutor.status == 'published':
            candidate = capture(tutor)
            # A wizard save may contain only fields such as levels/topics, or no
            # actual edit at all. Any distinct candidate gets a new decision target;
            # an unchanged pending/rejected version must not be requeued.
            if candidate != editable_before:
                current = tutor.versions.first()
                ProfileVersion.objects.filter(tutor=tutor, state='pending').update(state='superseded')
                tutor.submitted_at = timezone.now()
                tutor.moderation_note = ''
                if candidate != live:
                    ProfileVersion.objects.create(tutor=tutor, data=candidate)
                    notify_admins('system', 'Анкета обновлена', tutor.name, '/admin/profiles')
                elif current and current.state == 'rejected':
                    # Cancel a rejected draft without erasing its recorded note.
                    current.state = 'superseded'
                    current.save(update_fields=['state'])
            # `editing()` can return a copy holding private candidate fields.
            # Never write those fields directly to the live listing, even on a no-op.
            apply(tutor, live)
        elif changed and tutor.status in ('published', 'review', 'hidden'):
            tutor.submitted_at = timezone.now()
            if tutor.status != 'hidden':
                notify_admins('system', 'Анкета обновлена', tutor.name, '/admin/profiles')
        tutor.save()
        return Response(profile_json(tutor))


class SubmitProfileView(APIView):
    @transaction.atomic
    def post(self, request):
        tutor = my_tutor(request)
        tutor = Tutor.objects.select_for_update().get(pk=tutor.pk)
        moderated = settings.PRO_SANDBOX
        if moderated and tutor.status != 'published':
            from .publication import validate_listing
            validate_listing(tutor)
        if not moderated and (not tutor.name.strip() or not tutor.intro.strip() or not tutor.subjects or not tutor.price):
            raise ApiError('Заполните имя, описание, предметы и цену')
        if not moderated and not any(d.get('intervals') for d in tutor.week or []):
            raise ApiError('Откройте хотя бы одно время для записи в расписании')
        if tutor.status == 'hidden':
            if tutor.moderation_reviewed_at and (not tutor.submitted_at or tutor.submitted_at <= tutor.moderation_reviewed_at):
                raise ApiError('Сначала внесите изменения в анкету по замечанию модератора.')
            tutor.status = 'review'
            tutor.submitted_at = timezone.now()
            tutor.save(update_fields=['status', 'submitted_at'])
            notify_admins('system', 'Анкета повторно на проверке', tutor.name, '/admin/profiles')
        elif tutor.status == 'draft':
            tutor.status = 'review' if moderated else 'published'
            tutor.submitted_at = timezone.now()
            tutor.moderation_note = ''
            tutor.save(update_fields=['status', 'submitted_at', 'moderation_note'])
            notify_admins('system', 'Новая анкета ждёт проверки', tutor.name, '/admin/profiles')
            if not moderated:
                start_trial(tutor)
        # Published edits are queued by PATCH. Repeated submits do not duplicate notices.
        request.user.onboarded = True
        request.user.save(update_fields=['onboarded'])
        return Response(profile_json(tutor))


def _validated_week(payload):
    data = WeekIn(data=payload)
    data.is_valid(raise_exception=True)
    by_day = {d['weekday']: d['intervals'] for d in data.validated_data['days']}
    return [{'weekday': n, 'intervals': sorted(by_day.get(n, []), key=lambda i: i['from'])} for n in range(1, 8)]


class WeekView(APIView):
    def get(self, request):
        tutor = my_tutor(request)
        return Response({'days': tutor.week or EMPTY_WEEK, 'timeZone': tutor.timezone})

    @transaction.atomic
    def put(self, request):
        tutor = my_tutor(request)
        tutor = Tutor.objects.select_for_update().get(pk=tutor.pk)
        tutor.week = _validated_week(request.data)
        tutor.save(update_fields=['week'])
        return Response({'days': tutor.week, 'timeZone': tutor.timezone})


class ExceptionsView(APIView):
    def get(self, request):
        return Response([exception_json(e) for e in my_tutor(request).exceptions.all()])


class ExceptionDetailView(APIView):
    @transaction.atomic
    def put(self, request, date):
        tutor = my_tutor(request)
        tutor = Tutor.objects.select_for_update().get(pk=tutor.pk)
        data = ExceptionIn(data={**request.data, 'date': date})
        data.is_valid(raise_exception=True)
        v = data.validated_data
        ScheduleException.objects.update_or_create(tutor=tutor, date=v['date'], defaults={'kind': v['kind'], 'intervals': v.get('intervals', []) if v['kind'] != 'off' else []})
        return Response([exception_json(e) for e in tutor.exceptions.all()])

    @transaction.atomic
    def delete(self, request, date):
        tutor = my_tutor(request)
        tutor = Tutor.objects.select_for_update().get(pk=tutor.pk)
        tutor.exceptions.filter(date=date).delete()
        return Response([exception_json(e) for e in tutor.exceptions.all()])


class PhotoView(APIView):
    throttle_scope = 'upload'
    def post(self, request):
        my_tutor(request)
        return Response({'url': save_photo(request)})


class DocumentsView(APIView):
    @property
    def throttle_scope(self):
        # Reading the latest decision is not an upload. Normal account limits still apply.
        return 'upload' if self.request.method == 'POST' else None

    def get(self, request):
        return Response([document_json(d, request) for d in my_tutor(request).documents.all()])

    def post(self, request):
        from .documents import upload_document
        return Response(document_json(upload_document(request), request), status=201)


class DocumentReplaceView(APIView):
    throttle_scope = 'upload'

    def post(self, request, document_id):
        from .documents import replace_document
        return Response(document_json(replace_document(request, document_id), request))


class DocumentDetailView(APIView):
    def delete(self, request, document_id):
        from .documents import delete_document
        delete_document(request, document_id)
        return Response(status=204)


from core.views import APIView as AuthenticatedAPIView


class DocumentFileView(AuthenticatedAPIView):
    def get(self, request, document_id):
        from django.http import FileResponse
        from core.perm import require_user
        user = require_user(request)
        query = TutorDocument.objects.all()
        if user.role != 'admin':
            query = query.filter(tutor__user=user)
        doc = query.filter(pk=document_id).first()
        if doc is None or not doc.file:
            raise not_found('Документ не найден')
        try:
            stream = doc.file.open('rb')
        except FileNotFoundError:
            raise not_found('Документ не найден') from None
        ext = os.path.splitext(doc.file.name)[1].lower()
        response = FileResponse(stream, as_attachment=True, filename=f'document-{doc.pk}{ext}')
        response['Cache-Control'] = 'no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        return response
