from django.conf import settings
from rest_framework.authentication import BaseAuthentication


class SessionAuth(BaseAuthentication):
    """Сессия Django без токена CSRF: защиту дают SameSite=Lax cookie, JSON-only и проверка Origin (core.middleware)."""

    def authenticate(self, request):
        user = getattr(request._request, 'user', None)
        if user is None or not user.is_authenticated or not user.is_active:
            return None
        role = request._request.session.get('workspace_role') if settings.PRO_SANDBOX else None
        if role in ('student', 'tutor') and user.role != 'admin':
            if role == 'student' or user.tutor_id:
                user._session_role = role
        return (user, None)

    def authenticate_header(self, request):
        return 'Session'
