"""Assert the candidate behavior on rows actually written by the old Django code."""

from rest_framework.test import APIClient

from accounts.models import User
from chats.management.commands.contact_metrics import totals
from chats.models import Conversation
from payments.models import PlacementOrder
from scripts.restore_drill_fixture import EMAIL, verify
from tutors.models import TutorPlacement


def verify_upgrade():
    verify()
    student = User.objects.get(email=EMAIL)
    legacy = Conversation.objects.get(student=student)
    tutor = legacy.tutor
    # The original published row is still public, without placement rows or charges.
    anonymous = APIClient()
    catalog = anonymous.get('/tutors')
    detail = anonymous.get(f'/tutors/{tutor.pk}')
    assert catalog.status_code == detail.status_code == 200
    assert {row['id'] for row in catalog.json()['items']} == {tutor.pk}
    assert detail.json()['id'] == tutor.pk and tutor.status == 'published'
    assert detail.json()['studentPrice'] == 900
    owner = APIClient()
    owner.force_authenticate(user=tutor.user)
    placement = owner.get('/tutor/placement')
    assert placement.status_code == 200 and placement.json() == {
        'mode': 'free', 'published': True, 'visible': True, 'trialEndsAt': None,
        'endsAt': None, 'mockPriceRub': None, 'lastOrder': None,
    }
    assert owner.post('/tutor/placement/mock').status_code == 404
    assert not TutorPlacement.objects.exists() and not PlacementOrder.objects.exists()

    empty = totals()
    assert all(v['first_messages'] == v['first_replies'] == 0 for v in empty['contacts'].values())
    assert legacy.entry_source == 'legacy'
    assert legacy.first_sent_at is None and legacy.first_reply_at is None

    client = APIClient()
    client.force_authenticate(user=student)
    sent = client.post(f'/conversations/{legacy.pk}/messages',
                        {'text': 'Synthetic continuation', 'entrySource': 'learn'}, format='json')
    assert sent.status_code == 201, sent.json()
    response = owner.post(f'/conversations/{legacy.pk}/messages',
                          {'text': 'Synthetic answer in legacy chat'}, format='json')
    assert response.status_code == 201, response.json()
    assert totals() == empty
    legacy.refresh_from_db()
    assert legacy.entry_source == 'legacy'
    assert legacy.first_sent_at is None and legacy.first_reply_at is None

    fresh = User.objects.create_user('upgrade-new@example.invalid', name='Synthetic New Student')
    client.force_authenticate(user=fresh)
    chat = client.post('/conversations', {'tutorId': tutor.pk}, format='json')
    assert chat.status_code == 200, chat.json()
    url = f"/conversations/{chat.json()['id']}/messages"
    sent = client.post(url,
                        {'text': 'Synthetic first message', 'entrySource': 'learn'}, format='json')
    assert sent.status_code == 201, sent.json()
    response = owner.post(url, {'text': 'Synthetic answer'}, format='json')
    assert response.status_code == 201, response.json()
    assert totals()['contacts']['learn'] == {
        'first_messages': 1, 'first_replies': 1, 'students': 1, 'students_replied_to': 1,
    }
    assert not TutorPlacement.objects.exists() and not PlacementOrder.objects.exists()
