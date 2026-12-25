"""Durable idempotency for one tutor's normalized material creation."""
import hashlib
import json
import re

from django.db import transaction

from core.errors import ApiError, not_found
from tutors.models import Tutor

from .models import StudyTopic, TutorMaterial, TutorMaterialCreationReceipt


def validate_creation_key(value):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9._:-]{1,64}', value):
        raise ApiError('Неверный ключ повторного запроса', 400, 'invalid_idempotency_key')
    return value


def lock_material_owner(tutor):
    """Serialize creation, owner deletion and capacity checks for this tutor only."""
    locked = Tutor.objects.select_for_update().filter(pk=tutor.pk, user_id=tutor.user_id).first()
    if locked is None:
        raise not_found('Анкета не найдена')
    return locked


def _payload_hash(title, body, subject):
    # Input has already been trimmed/validated exactly as for legacy material creation.
    normalized = json.dumps({'title': title, 'body': body, 'subject': subject},
                            sort_keys=True, separators=(',', ':'), ensure_ascii=True)
    return hashlib.sha256(normalized.encode('ascii')).hexdigest()


def _active_material(receipt, *, lock=False):
    if receipt.material_id is None:
        return None
    # Defense in depth: a corrupt or repaired receipt may never expose another tutor's data.
    queryset = TutorMaterial.objects.filter(pk=receipt.material_id, tutor_id=receipt.tutor_id)
    if lock:
        queryset = queryset.select_for_update()
    material = queryset.first()
    if material is None or StudyTopic.objects.filter(material=material, withdrawn_at__isnull=False).exists():
        return None
    return material


def lookup_creation(tutor, key):
    """Read-only status. No receipt is inserted before an actual successful create."""
    receipt = TutorMaterialCreationReceipt.objects.filter(tutor=tutor, key=key).first()
    if receipt is None:
        return 'not_found', None
    material = _active_material(receipt)
    return ('created', material) if material is not None else ('removed', None)


@transaction.atomic
def create_material(tutor, *, title, body, subject, key=None):
    tutor = lock_material_owner(tutor)
    fingerprint = _payload_hash(title, body, subject) if key is not None else None
    if key is not None:
        receipt = TutorMaterialCreationReceipt.objects.filter(tutor=tutor, key=key).first()
        if receipt is not None:
            if receipt.payload_hash != fingerprint:
                raise ApiError('Этот ключ уже использован для другого материала', 409, 'idempotency_conflict')
            material = _active_material(receipt, lock=True)
            if material is None:
                raise ApiError('Созданный материал уже удален', 409, 'material_deleted')
            return material
    # A replay remains available at the limit. Every new create (including
    # legacy callers without a key) checks capacity under the same Tutor lock.
    if tutor.materials.filter(study_topic__withdrawn_at__isnull=True).count() >= 20:
        raise ApiError('Можно добавить до 20 материалов', 409, 'too_many')
    material = TutorMaterial.objects.create(tutor=tutor, title=title, body=body, subject=subject)
    if key is not None:
        TutorMaterialCreationReceipt.objects.create(tutor=tutor, key=key, payload_hash=fingerprint, material=material)
    return material
