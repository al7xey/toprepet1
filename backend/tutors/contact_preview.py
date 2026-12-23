"""Disconnected, synthetic-only channel for exercising tutor contact requirements."""
import re
import secrets
from datetime import timedelta
from uuid import uuid4

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework.response import Response
from core.errors import ApiError, not_found
from core.perm import my_tutor
from core.views import TutorAPIView
from .models import PreviewContactProof, Tutor


def enabled():
    # The commercial sandbox alone is not authority to simulate contact verification.
    return settings.PRO_SANDBOX and settings._LOCAL_AI_PREVIEW


def digest(purpose, value):
    return salted_hmac('toprepet.local-contact.'+purpose, value, algorithm='sha256').hexdigest()


def email_recipient(tutor):
    return digest('email', f'{tutor.user_id}:{tutor.user.email.strip().lower()}') if tutor.user_id else ''


def proofs(tutor):
    rows = {row.channel:row for row in PreviewContactProof.objects.filter(tutor=tutor,verified=True)}
    email = rows.get('email')
    return {'email': bool(email and constant_time_compare(email.recipient,email_recipient(tutor))) or bool(tutor.user_id and tutor.user.has_mailbox_proof()),
            'phone': 'phone' in rows}


def require_contacts(tutor):
    if enabled() and not all(proofs(tutor).values()):
        raise ApiError('Подтвердите почту и телефон на локальном стенде',403,'contact_proof_required')


def active(row):
    return not row.verified and row.attempts < 5 and row.issued_at + timedelta(minutes=10) > timezone.now()


@transaction.atomic
def deliver_local_code(challenge):
    if not enabled():
        raise ValueError('Доступно только на изолированном стенде')
    row = PreviewContactProof.objects.select_for_update().filter(challenge=challenge).first()
    if not row or not active(row) or row.code_digest:
        raise ValueError('Новый тестовый код недоступен')
    code = f'{secrets.randbelow(1000000):06d}'
    row.code_digest = digest('code', f'{row.challenge}:{code}')
    row.save(update_fields=['code_digest'])
    return code


class ContactPreviewView(TutorAPIView):
    def get(self, request):
        if not enabled():
            raise not_found('Стенд отключён')
        tutor = my_tutor(request)
        pending = {row.channel: str(row.challenge) for row in PreviewContactProof.objects.filter(tutor=tutor,verified=False) if active(row)}
        return Response({**proofs(tutor), 'pending': pending})

    @transaction.atomic
    def post(self, request):
        if not enabled():
            raise not_found('Стенд отключён')
        tutor = Tutor.objects.select_for_update(of=('self',)).select_related('user').get(pk=my_tutor(request).pk)
        channel = request.data.get('channel')
        if channel not in ('email','phone'):
            raise ApiError('Выберите почту или телефон')
        row = PreviewContactProof.objects.select_for_update().filter(tutor=tutor,channel=channel).first()
        if request.data.get('action') == 'verify':
            code = request.data.get('code')
            if (not isinstance(code,str) or not re.fullmatch(r'[0-9]{6}',code) or not row or not active(row)
                    or str(row.challenge) != request.data.get('challenge') or not row.code_digest):
                raise ApiError('Код не подходит или истёк')
            row.attempts += 1
            row.verified = constant_time_compare(row.code_digest,digest('code',f'{row.challenge}:{code}'))
            if channel == 'email' and not constant_time_compare(row.recipient,email_recipient(tutor)):
                row.verified = False
            if row.verified or row.attempts == 5:
                row.code_digest = ''
            row.save(update_fields=['verified','attempts','code_digest'])
            if not row.verified:
                # Return normally: the unsuccessful attempt must commit.
                return Response({'message':'Код не подходит или истёк'},status=400)
            return Response(proofs(tutor))
        if request.data.get('action') != 'issue':
            raise ApiError('Неизвестное действие')
        if row and row.issued_at > timezone.now()-timedelta(seconds=60):
            raise ApiError('Повторите через минуту',429)
        if channel == 'email':
            if not tutor.user.email.lower().endswith('@example.invalid'):
                raise ApiError('Для стенда используйте почту в домене example.invalid')
            recipient = email_recipient(tutor)
        else:
            number = request.data.get('phone')
            if not isinstance(number,str) or not re.fullmatch(r'\+120255501[0-9]{2}',number):
                raise ApiError('На стенде разрешены только вымышленные номера +12025550100…0199')
            recipient = digest('phone',f'{tutor.user_id}:{number}')
        row, _ = PreviewContactProof.objects.update_or_create(tutor=tutor,channel=channel,defaults={
            'recipient':recipient,'challenge':uuid4(),'issued_at':timezone.now(),'code_digest':'','attempts':0,'verified':False})
        return Response({'challenge':str(row.challenge)},status=201)
