"""Account-owned data, never a generic model or message dump."""

from django.db import transaction
from rest_framework import serializers
from rest_framework.response import Response

from core.audit import record
from core.errors import ApiError
from core.models import SecurityEvent
from core.views import APIView
from .models import User
from .serializers import PasswordField


class ConfirmIdentity(serializers.Serializer):
    password = PasswordField()


def require_account_role(user):
    if user.role not in ('student', 'tutor'):
        raise ApiError('Операция недоступна для этой роли', 403, 'role')


def pending_deletion(user):
    return SecurityEvent.objects.filter(actor=user, action='account.delete_request', outcome='pending').first()


def deletion_receipt(item):
    return {'requestId': f'D-{item.pk}', 'status': 'pending'}


def private_response(payload):
    response = Response(payload)
    response['Cache-Control'] = 'no-store'
    return response


class AccountDataView(APIView):
    throttle_scope = 'auth'

    def post(self, request, action):
        require_account_role(request.user)
        parsed = ConfirmIdentity(data=request.data)
        parsed.is_valid(raise_exception=True)
        with transaction.atomic():
            user = User.objects.select_for_update(no_key=True).get(pk=request.user.pk)
            if not user.is_active or not user.check_password(parsed.validated_data['password']):
                raise ApiError('Текущий пароль указан неверно')
            if action == 'export':
                from tutors.models import SavedTutor

                receipt = SecurityEvent.objects.filter(actor=user, action='account.signup_terms').first()
                payload = {
                    'schemaVersion': 1,
                    'account': {
                        'name': user.name, 'email': user.email, 'role': user.role,
                        'timezone': user.timezone, 'emailVerified': user.email_verified,
                        'registeredAt': user.date_joined.isoformat(), 'onboarded': user.onboarded,
                    },
                    'onboarding': {key: user.onboarding[key] for key in ('forWhom', 'subjects', 'goal') if key in user.onboarding},
                    'favoriteTutorIds': list(SavedTutor.objects.filter(student=user).order_by('-created_at', 'pk').values_list('tutor_id', flat=True)),
                    'signupTerms': ({'version': receipt.outcome, 'acceptedAt': receipt.at.isoformat()} if receipt else None),
                }
                record(user, 'account.export_basics', user.pk)
            elif action == 'delete-request':
                item = pending_deletion(user) or record(user, 'account.delete_request', user.pk, 'pending')
                payload = deletion_receipt(item)
            else:
                raise ApiError('Действие не найдено', 404, 'not_found')
        return private_response(payload)


class AccountDeletionRequestView(AccountDataView):
    def get(self, request, action):
        # A logged-in account can recover only its own receipt. A password is
        # still required to create a request via the inherited POST handler.
        require_account_role(request.user)
        item = pending_deletion(request.user)
        return private_response({'request': deletion_receipt(item) if item else None})
