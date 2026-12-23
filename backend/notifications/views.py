from django.conf import settings
from rest_framework.response import Response
from core.views import APIView

from core.perm import require_user
from core.utils import iso


def notification_json(n) -> dict:
    return {'id': n.id, 'kind': n.kind, 'title': n.title, 'text': n.text, 'at': iso(n.at), 'read': n.read, 'link': n.link}


def visible_notifications(user):
    rows = user.notifications.all()
    if not settings.PRO_SANDBOX or user.active_role == 'admin':
        return rows
    other_prefix = '/tutor/' if user.active_role == 'student' else '/me/'
    return rows.exclude(link__startswith=other_prefix).exclude(link__startswith='/admin/')


class NotificationsView(APIView):
    def get(self, request):
        user = require_user(request)
        return Response([notification_json(n) for n in visible_notifications(user)[:200]])


class ReadOneView(APIView):
    def post(self, request, note_id):
        visible_notifications(require_user(request)).filter(id=note_id).update(read=True)
        return Response(status=204)


class ReadAllView(APIView):
    def post(self, request):
        visible_notifications(require_user(request)).filter(read=False).update(read=True)
        return Response(status=204)
