from django.db import models
from core.ids import ShortIdField


class ProMaterialDraft(models.Model):
    """Private, tutor-owned working notes; never a published TutorMaterial."""
    id = ShortIdField('pmd')
    tutor = models.ForeignKey('tutors.Tutor', on_delete=models.CASCADE, related_name='pro_material_drafts')
    request_key = models.UUIDField()
    kind = models.CharField(max_length=12)
    topic = models.CharField(max_length=120)
    level = models.CharField(max_length=80)
    goal = models.CharField(max_length=240)
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at', 'pk']
        constraints = [models.UniqueConstraint(fields=['tutor', 'request_key'], name='one_pro_material_per_request')]
