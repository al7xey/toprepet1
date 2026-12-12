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


class AccountDataView(APIView):
    throttle_scope = 'auth'

    def post(self, request, action):
        if request.user.role not in ('student', 'tutor'):
            raise ApiError('Операция недоступна для этой роли', 403, 'role')
        parsed = ConfirmIdentity(data=request.data)
        parsed.is_valid(raise_exception=True)
        with transaction.atomic():
            user = User.objects.select_for_update(no_key=True).get(pk=request.user.pk)
            if not user.is_active or not user.check_password(parsed.validated_data['password']):
                raise ApiError('Текущий пароль указан неверно')
            if action == 'export':
                receipt = SecurityEvent.objects.filter(actor=user, action='account.signup_terms').first()
                payload = {
                    'schemaVersion': 1,
                    'account': {
                        'name': user.name, 'email': user.email, 'role': user.role,
                        'timezone': user.timezone, 'emailVerified': user.email_verified,
                        'registeredAt': user.date_joined.isoformat(), 'onboarded': user.onboarded,
                    },
                    'onboarding': {key: user.onboarding[key] for key in ('forWhom', 'subjects', 'goal') if key in user.onboarding},
                    'signupTerms': ({'version': receipt.outcome, 'acceptedAt': receipt.at.isoformat()} if receipt else None),
                }
                record(user, 'account.export_basics', user.pk)
            elif action == 'delete-request':
                item = SecurityEvent.objects.filter(
                    actor=user, action='account.delete_request', outcome='pending',
                ).first() or record(user, 'account.delete_request', user.pk, 'pending')
                payload = {'requestId': f'D-{item.pk}', 'status': 'pending'}
            else:
                raise ApiError('Действие не найдено', 404, 'not_found')
        response = Response(payload)
        response['Cache-Control'] = 'no-store'
        return response
