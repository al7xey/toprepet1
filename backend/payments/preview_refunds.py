"""Reverse only the unused simulated service interval; never move money or modify a lesson."""
from datetime import timedelta

from learning.models import PracticePlan

from .models import PreviewRefund, PreviewSubscriptionOrder, ProAccess


def unused_refund(owner, order, now, *, reason='owner-request-preview'):
    if order.status == 'refunded':
        return
    if order.product == 'pro':
        access = ProAccess.objects.select_for_update().get(tutor__user=owner)
        paid, trial = 'paid_until', 'trial_until'
    else:
        access = PracticePlan.objects.select_for_update().get(student=owner)
        paid, trial = 'paid_end', 'trial_end'
    start = order.effective_from or order.starts_at
    until = order.effective_until or order.ends_at
    # A past day has already been used. A future stacked renewal can still be
    # completely withdrawn. Other paid orders retain their full unused duration.
    unused = max(timedelta(0), until-max(start,now))
    if unused:
        others = PreviewSubscriptionOrder.objects.select_for_update().filter(
            owner=owner, product=order.product, status='confirmed').exclude(pk=order.pk).order_by('starts_at','pk')
        for later in others:
            old_start = later.effective_from or later.starts_at
            if old_start >= until:
                later.effective_from = old_start-unused
                later.effective_until = (later.effective_until or later.ends_at)-unused
                later.save(update_fields=['effective_from','effective_until'])
        paid_end = getattr(access, paid)
        trial_end = getattr(access, trial)
        adjusted_end = max(now, paid_end-unused)
        setattr(access, paid, adjusted_end)
        if trial_end and trial_end > paid_end:
            setattr(access, trial, trial_end-(paid_end-adjusted_end))
    access.revision += 1
    access.save(update_fields=[paid,trial,'revision'])
    PreviewRefund.objects.create(order=order, unused_service=unused, reason=reason, recorded_at=now)
    order.status = 'refunded'
    order.history.get_or_create(event='refunded')
