import uuid

from core.inputs import boolean_input
from django.db import transaction
from django.db.models import Exists, F, OuterRef, Q
from rest_framework import serializers
from django.utils import timezone
from rest_framework.response import Response
from core.views import APIView

from core.errors import ApiError, not_found
from core.perm import require_role, require_user
from core.utils import iso
from notifications.models import Notification
from notifications.service import notify, notify_admins
from requests_board.models import RequestResponse
from services.contacts import CONTACTS_MESSAGE, has_contacts
from services.images import normalize_photo
from tutors.placement import contactable_tutors, reachable_tutors, visible_tutors

from .entry import record_conversion
from .models import Conversation, ConversationReport, Message
from .service import has_started, open_student_conversation


def conversation_json(c, user) -> dict:
    tutor_side = user.active_role == 'tutor'
    data = {
        'id': c.id, 'peerName': c.student.name if tutor_side else c.tutor.name, 'peerPhoto': None if tutor_side else (c.tutor.photo or None),
        'peerRole': 'student' if tutor_side else 'tutor', 'lastMessage': c.last_message, 'updatedAt': iso(c.updated_at),
        'unread': c.unread_tutor if tutor_side else c.unread_student, 'tutorId': c.tutor_id, 'studentId': c.student_id,
    }
    if user.active_role == 'student':
        data['profileVisible'] = c.profile_visible if hasattr(c, 'profile_visible') else visible_tutors().filter(pk=c.tutor_id).exists()
    if c.blocked:
        data['blocked'] = True
    return data


def message_json(m, peer_read_at=None, viewer_id=None, request=None) -> dict:
    """`read`: для своих сообщений — собеседник открыл диалог после отправки; чужие считаются прочитанными."""
    own = viewer_id is not None and m.author_id == viewer_id
    read = bool(peer_read_at and m.at <= peer_read_at) if own else True
    data = {'id': m.id, 'conversationId': m.conversation_id, 'authorId': m.author_id, 'kind': m.kind, 'text': m.text, 'at': iso(m.at), 'read': read}
    if m.attachment and request:
        data['imageUrl'] = request.build_absolute_uri(f'/conversations/{m.conversation_id}/messages/{m.pk}/image')
    elif m.image:
        # Legacy public files must be migrated; do not advertise public URLs.
        data['imageUrl'] = request.build_absolute_uri(f'/conversations/{m.conversation_id}/messages/{m.pk}/image') if request else None
    if m.card:
        data['card'] = m.card
    return data


def participant_chats(user, *, include_profile=False):
    query = Conversation.objects.select_related('tutor', 'student')
    if user.active_role == 'student':
        query = query.filter(student=user)
        if include_profile:
            query = query.annotate(profile_visible=Exists(visible_tutors().filter(pk=OuterRef('tutor_id'))))
        return query
    if user.active_role == 'tutor':
        return query.filter(tutor__user=user)
    return query.none()


def mine(user, conversation_id: str, *, lock=False, include_profile=False) -> Conversation:
    query = participant_chats(user, include_profile=include_profile)
    if lock:
        query = query.select_for_update(of=('self',))
    c = query.filter(id=conversation_id).first()
    if c is None:
        raise not_found('Диалог не найден')
    return c


class ConversationsView(APIView):
    def get(self, request):
        user = require_user(request)
        query = participant_chats(user, include_profile=True)
        if user.active_role == 'tutor':
            accepted = RequestResponse.objects.filter(
                request__student_id=OuterRef('student_id'), tutor_id=OuterRef('tutor_id'), status='accepted',
            )
            # Opening the composer is a private draft, not contact with the tutor.
            query = query.filter(
                Q(first_sent_at__isnull=False) | Q(entry_source='legacy')
                | Q(Exists(Message.objects.filter(conversation_id=OuterRef('pk'))))
                | Q(Exists(accepted)),
            )
        return Response([conversation_json(c, user) for c in query])

    def post(self, request):
        user = require_role(request, 'student')
        tutor_id = str(request.data.get('tutorId', ''))
        return Response(conversation_json(open_student_conversation(user, tutor_id), user))


class ConversationView(APIView):
    def get(self, request, conversation_id):
        user = require_user(request)
        return Response(conversation_json(mine(user, conversation_id, include_profile=True), user))


class MessagePageIn(serializers.Serializer):
    before = serializers.CharField(max_length=40, required=False)
    limit = serializers.IntegerField(min_value=1, max_value=100, default=100)


class MessagesView(APIView):
    throttle_scope = 'message'

    def get(self, request, conversation_id):
        user = require_user(request)
        c = mine(user, conversation_id)
        parsed = MessagePageIn(data=request.query_params)
        parsed.is_valid(raise_exception=True)
        data = parsed.validated_data
        query = c.messages.all()
        if data.get('before'):
            anchor = query.filter(pk=data['before']).first()
            if anchor is None:
                raise not_found('Сообщение не найдено')
            query = query.filter(Q(at__lt=anchor.at) | Q(at=anchor.at, id__lt=anchor.id))
        page = list(query.order_by('-at', '-id')[:data['limit']])
        page.reverse()
        peer_read_at = c.student_read_at if user.active_role == 'tutor' else c.tutor_read_at
        return Response([message_json(m, peer_read_at, user.id, request) for m in page])

    @transaction.atomic
    def post(self, request, conversation_id):
        user = require_user(request)
        c = mine(user, conversation_id, lock=True)
        if c.blocked:
            raise ApiError('Диалог заблокирован: писать в него нельзя', 403, 'blocked')
        if user.active_role == 'student':
            recipients = reachable_tutors() if has_started(c) else contactable_tutors(user)
            if not recipients.filter(pk=c.tutor_id).exists():
                raise ApiError('Собеседник недоступен. Старые сообщения сохранены.', 409, 'recipient_unavailable')
        if user.active_role == 'tutor' and not c.student.is_active:
            raise ApiError('Собеседник недоступен. Старые сообщения сохранены.', 409, 'recipient_unavailable')
        text = str(request.data.get('text', '')).strip()
        has_file = bool(request.FILES.get('file'))
        if not text and not has_file:
            raise ApiError('Напишите сообщение')
        if len(text) > 2000:
            raise ApiError('Сообщение слишком длинное')
        if text and has_contacts(text):
            raise ApiError(CONTACTS_MESSAGE)
        request_id = None
        if 'clientRequestId' in request.data:
            if has_file:
                raise ApiError('Идентификатор повтора поддерживается только для текста')
            try:
                request_id = uuid.UUID(str(request.data['clientRequestId']))
            except ValueError:
                raise ApiError('Некорректный идентификатор отправки') from None
            # The participant and conversation permissions were checked above, and
            # the row lock serializes overlapping sends on PostgreSQL.
            previous = c.messages.filter(author=user, client_request_id=request_id).first()
            if previous:
                if previous.text != text:
                    raise ApiError('Этот идентификатор уже использован для другого сообщения', 409, 'idempotency_conflict')
                read_at = c.student_read_at if user.active_role == 'tutor' else c.tutor_read_at
                return Response(message_json(previous, read_at, user.id, request))
        from django.core.files.base import ContentFile
        m = Message(conversation=c, author=user, client_request_id=request_id, kind='photo' if has_file else 'text', text=text)
        if has_file:
            data, ext = normalize_photo(request.FILES['file'])
            m.attachment.save(uuid.uuid4().hex + '.' + ext, ContentFile(data), save=False)
        m.save()
        text = text or 'Фото'
        mine_side = user.active_role == 'tutor'
        # The conversation is already locked until this message and its counters commit.
        milestones = {}
        if not mine_side and not c.entry_source:
            source = request.data.get('entrySource')
            milestones = {'entry_source': source if source in ('learn', 'search') else 'unknown',
                          'first_sent_at': m.at}
            record_conversion(request.data.get('entryVisit'), source, m.at)
            from .journey import record_contact
            record_contact(request.data.get('journeyToken'),request.data.get('contactMethod'),c,user,m.at)
        elif mine_side and c.first_sent_at and not c.first_reply_at:
            milestones = {'first_reply_at': m.at}
        counter = 'unread_student' if mine_side else 'unread_tutor'
        Conversation.objects.filter(id=c.id).update(
            last_message=text[:300], updated_at=timezone.now(),
            **{counter: F(counter) + 1}, **milestones,
        )
        c.refresh_from_db()
        recipient, unread = (c.student, c.unread_student) if mine_side else (c.tutor.user, c.unread_tutor)
        if unread == 1:  # одно уведомление на серию сообщений
            notify(recipient, 'message', 'Новое сообщение', f'{user.name}: {text[:120]}', f'/me/chats/{c.id}' if mine_side else f'/tutor/chats/{c.id}')
        return Response(message_json(m, None, user.id, request), status=201)


class MessageView(APIView):
    @transaction.atomic
    def delete(self, request, conversation_id, message_id):
        user = require_user(request)
        c = mine(user, conversation_id, lock=True)
        m = c.messages.filter(id=message_id, author=user).exclude(kind='event').first()
        if not m:
            raise ApiError('Можно удалить только своё сообщение', 404, 'not_found')
        m.delete()
        last = c.messages.order_by('-at', '-id').first()
        from_tutor = user.active_role == 'tutor'
        recipient = c.student if from_tutor else c.tutor.user
        side = 'student' if from_tutor else 'tutor'
        read_at = getattr(c, side + '_read_at')
        pending = c.messages.filter(author__isnull=False)
        if recipient:
            pending = pending.exclude(author=recipient)
        if read_at:
            pending = pending.filter(at__gt=read_at)
        unread = pending.count()
        Conversation.objects.filter(id=c.id).update(
            last_message=((last.text or 'Фото') if last else '')[:300],
            **{'unread_' + side: unread},
        )
        if recipient and unread == 0:
            route = '/me/chats/' if from_tutor else '/tutor/chats/'
            Notification.objects.filter(
                user=recipient, kind='message', title='Новое сообщение', link=route + c.id, read=False,
            ).update(read=True)
        return Response(status=204)


class ReportView(APIView):
    throttle_scope = 'report'

    @transaction.atomic
    def post(self, request, conversation_id):
        user = require_user(request)
        c = mine(user, conversation_id, lock=True)
        supplied = request.data.get('reason')
        reason = supplied.strip() if isinstance(supplied, str) else ''
        if not reason or len(reason) > 300:
            raise ApiError('Опишите причину жалобы: до 300 символов')
        block = boolean_input(request.data, 'block', default=False)
        request_id = None
        if 'clientRequestId' in request.data:
            try:
                request_id = uuid.UUID(str(request.data['clientRequestId']))
            except ValueError:
                raise ApiError('Некорректный идентификатор отправки') from None
            # Current participant access was checked under the conversation row lock.
            # A committed attempt returns its receipt without another notice or block.
            previous = c.moderation_cases.filter(reporter=user, client_request_id=request_id).first()
            if previous:
                if previous.reason != reason or previous.requested_block != block:
                    raise ApiError('Этот идентификатор уже использован для другой жалобы', 409, 'idempotency_conflict')
                return Response({'id': previous.pk, 'blocked': c.blocked})
        case = ConversationReport.objects.create(
            conversation=c, reporter=user, reason=reason, requested_block=block, client_request_id=request_id,
        )
        if block and not c.blocked:
            c.blocked = True
            c.save(update_fields=['blocked'])
        notify_admins('message', 'Жалоба на диалог', f'Обращение № {case.pk}', f'/admin/chat-reports?id={case.pk}')
        return Response({'id': case.pk, 'blocked': c.blocked}, status=201)


class ReadView(APIView):
    @transaction.atomic
    def post(self, request, conversation_id):
        user = require_user(request)
        c = mine(user, conversation_id, lock=True)
        through = request.data.get('throughMessageId')
        if through is not None and (not isinstance(through, str) or len(through) > 40):
            raise ApiError('Неверный идентификатор сообщения')
        anchor = c.messages.filter(pk=through).first() if through else c.messages.order_by('-at', '-id').first()
        if through and anchor is None:
            raise not_found('Сообщение не найдено')
        side_name = 'tutor' if user.active_role == 'tutor' else 'student'
        previous = getattr(c, side_name + '_read_at')
        cutoff = max(anchor.at, previous) if anchor and previous else anchor.at if anchor else timezone.now()
        unread = c.messages.filter(at__gt=cutoff, author__isnull=False).exclude(author=user).count()
        Conversation.objects.filter(pk=c.pk).update(**{'unread_' + side_name: unread, side_name + '_read_at': cutoff})
        return Response(status=204)


class ImageView(APIView):
    def get(self, request, conversation_id, message_id):
        from django.http import FileResponse
        user = require_user(request)
        c = mine(user, conversation_id)
        m = c.messages.filter(pk=message_id).first()
        if m is None or not m.attachment:
            raise not_found('Фото не найдено')
        try:
            stream = m.attachment.open('rb')
        except FileNotFoundError:
            raise not_found('Фото не найдено') from None
        ext = m.attachment.name.rsplit('.', 1)[-1].lower()
        mime = {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp'}.get(ext)
        if not mime:
            stream.close()
            raise not_found('Фото не найдено')
        return FileResponse(stream, content_type=mime)
