from uuid import uuid4
from django.conf import settings
from django.db import models

from core.ids import ShortIdField


class Card(models.Model):
    id = ShortIdField('card')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='cards')
    brand = models.CharField(max_length=20)
    last4 = models.CharField(max_length=4)
    primary = models.BooleanField(default=False)
    provider_token = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user'], condition=models.Q(primary=True), name='card_one_primary_per_user')]
        ordering = ['created_at']


class PaymentRecord(models.Model):
    KINDS = [('hold', 'hold'), ('charge', 'charge'), ('refund', 'refund'), ('release', 'release')]
    id = ShortIdField('p')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='payments')
    lesson = models.ForeignKey('lessons.Lesson', on_delete=models.CASCADE, related_name='payment_records')
    title = models.CharField(max_length=200)
    amount = models.PositiveIntegerField()
    kind = models.CharField(max_length=10, choices=KINDS)
    card_last4 = models.CharField(max_length=4, blank=True)
    provider_ref = models.CharField(max_length=100, blank=True)
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-at']


class PayoutSettings(models.Model):
    tutor = models.OneToOneField('tutors.Tutor', on_delete=models.CASCADE, related_name='payout')
    inn = models.CharField(max_length=12, blank=True)
    card_last4 = models.CharField(max_length=4, blank=True)
    card_token = models.CharField(max_length=200, blank=True)
    self_employed_confirmed = models.BooleanField(default=False)


class PlacementOrder(models.Model):
    """One checkout for one month of placement, independent of lesson payments."""
    id = ShortIdField('place')
    placement = models.ForeignKey('tutors.TutorPlacement', on_delete=models.PROTECT, related_name='orders')
    amount_rub = models.PositiveIntegerField()
    status = models.CharField(max_length=10, choices=[('pending', 'Pending'), ('confirmed', 'Confirmed'),
                                                     ('cancelled', 'Cancelled')], default='pending')
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['placement'], condition=models.Q(status='pending'),
                                    name='one_pending_placement_order'),
        ]


class ProAccess(models.Model):
    tutor = models.OneToOneField('tutors.Tutor', on_delete=models.CASCADE, related_name='pro_access')
    trial_until = models.DateTimeField(null=True)
    paid_until = models.DateTimeField(null=True)
    link_only = models.BooleanField(default=False)
    return_on = models.DateField(null=True, blank=True, db_index=True)
    return_notified_at = models.DateTimeField(null=True, blank=True)
    revision = models.PositiveIntegerField(default=0)


class ProReceipt(models.Model):
    id = ShortIdField('sandbox')
    access = models.ForeignKey(ProAccess, on_delete=models.CASCADE, related_name='receipts')
    revision = models.PositiveIntegerField()
    amount = models.PositiveIntegerField()
    currency = models.CharField(max_length=3, default='RUB')
    product = models.CharField(max_length=32, default='pro-30-v1')
    created_at = models.DateTimeField(auto_now_add=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()

    class Meta:
        unique_together = [('access', 'revision')]

class PreviewSubscriptionOrder(models.Model):
    """Commercial providers cannot call this local state machine."""
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    product = models.CharField(max_length=8)
    offer_version = models.CharField(max_length=30)
    days = models.PositiveSmallIntegerField(default=30)
    key = models.UUIDField()
    amount = models.PositiveIntegerField()
    currency = models.CharField(max_length=3, default='RUB')
    status = models.CharField(max_length=12, default='pending')
    receipt_state = models.CharField(max_length=12, default='none')
    receipt_id = models.CharField(max_length=80, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    starts_at = models.DateTimeField(null=True)
    ends_at = models.DateTimeField(null=True)
    effective_from = models.DateTimeField(null=True)
    effective_until = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['owner', 'product', 'key'], name='preview_subscription_owner_key'),
            models.UniqueConstraint(fields=['owner', 'product'], condition=models.Q(status='pending'), name='preview_one_pending_per_product'),
        ]

class PreviewOrderTransition(models.Model):
    order = models.ForeignKey(PreviewSubscriptionOrder, related_name='history', on_delete=models.CASCADE)
    event = models.CharField(max_length=30)
    occurred_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['order','event'], name='preview_order_distinct_event')]

class PreviewRefund(models.Model):
    order = models.OneToOneField(PreviewSubscriptionOrder, related_name='refund', on_delete=models.CASCADE)
    unused_service = models.DurationField()
    reason = models.CharField(max_length=50)
    recorded_at = models.DateTimeField()

class PreviewNoticePreference(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    product = models.CharField(max_length=8)
    email_allowed = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['owner','product'], name='preview_owner_notice_pref')]


class PreviewPeriodNotice(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    product = models.CharField(max_length=8)
    kind = models.CharField(max_length=8)
    ends_at = models.DateTimeField()
    milestone = models.CharField(max_length=16)
    channel = models.CharField(max_length=16)
    title = models.CharField(max_length=160)
    body = models.CharField(max_length=240)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['owner','product','kind','ends_at','milestone','channel'],name='preview_notice_per_period_channel')]


class PreviewSupportAction(models.Model):
    """Append-only via the support API. No bank, fiscal or lesson records."""
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    order = models.ForeignKey(PreviewSubscriptionOrder, related_name='support_actions', on_delete=models.CASCADE)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    key = models.UUIDField()
    action = models.CharField(max_length=12)
    days = models.SmallIntegerField(default=0)
    reason = models.CharField(max_length=240)
    before = models.DateTimeField(null=True)
    after = models.DateTimeField(null=True)
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['actor','key'],name='local_support_actor_attempt')]
