from rest_framework import serializers
from django.conf import settings


PASSWORD_MAX_LENGTH = 1024
SIGNUP_TERMS_VERSION = 'registration-v1'


class PasswordField(serializers.CharField):
    def __init__(self):
        super().__init__(max_length=PASSWORD_MAX_LENGTH, trim_whitespace=False, error_messages={
            'max_length': 'Пароль должен содержать не больше {max_length} символов',
        })


NOTIFY_DEFAULTS = {'lessons': True, 'messages': True, 'reminders': True}


def user_json(user, *, role=None) -> dict:
    role = role or user.active_role
    data = {
        'id': user.id, 'role': role, 'name': user.name, 'email': user.email, 'emailVerified': user.email_verified,
        'timezone': user.timezone, 'onboarded': user.onboarded, 'photo': user.photo or None,
        'notifications': {**NOTIFY_DEFAULTS, **(user.notify_prefs or {})},
    }
    if settings.PRO_SANDBOX and user.role != 'admin':
        data['canSwitchRole'] = True
    if role == 'tutor' and user.tutor_id:
        data['tutorId'] = user.tutor_id
    return data


class SignupIn(serializers.Serializer):
    role = serializers.ChoiceField(choices=['student', 'tutor'])
    name = serializers.CharField(max_length=120, trim_whitespace=True)
    email = serializers.EmailField(max_length=254)
    password = PasswordField()
    termsVersion = serializers.ChoiceField(choices=[SIGNUP_TERMS_VERSION], error_messages={
        'required': 'Подтвердите актуальные правила регистрации',
        'invalid_choice': 'Правила регистрации обновились. Обновите страницу и ознакомьтесь с ними.',
    })


class LoginIn(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = PasswordField()


class OnboardingIn(serializers.Serializer):
    forWhom = serializers.CharField(max_length=120, allow_blank=True, required=False)
    subjects = serializers.ListField(child=serializers.CharField(max_length=80), max_length=12, required=False,
                                     error_messages={'max_length': 'Можно выбрать не больше 12 предметов.'})
    goal = serializers.CharField(max_length=200, allow_blank=True, required=False)


class MePatchIn(serializers.Serializer):
    name = serializers.CharField(max_length=120, required=False)
    timezone = serializers.CharField(max_length=64, required=False)
    notifications = serializers.DictField(child=serializers.BooleanField(), required=False)


class PasswordChangeIn(serializers.Serializer):
    current = PasswordField()
    password = PasswordField()


class ResetConfirmIn(serializers.Serializer):
    token = serializers.CharField(max_length=128)
    password = PasswordField()


class EmailIn(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class TokenIn(serializers.Serializer):
    token = serializers.CharField(max_length=128)
