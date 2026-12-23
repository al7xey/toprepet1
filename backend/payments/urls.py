from django.conf import settings
from django.urls import path

from . import views, placement, pro
from .preview_support import PreviewSupportView
from .preview_orders import PreviewHistoryView, PreviewOrderView
from .period_notices import PreviewNoticePreferenceView

urlpatterns = [
    path('admin/preview-subscriptions', PreviewSupportView.as_view()),
    path('admin/preview-subscriptions/<uuid:ref>', PreviewSupportView.as_view()),
    path('me/preview-period-notices/<slug:product>', PreviewNoticePreferenceView.as_view()),
    path('me/preview-orders/<slug:product>/history', PreviewHistoryView.as_view()),
    path('me/preview-orders/<slug:product>', PreviewOrderView.as_view()),
    path('tutor/pro', pro.ProView.as_view()),
    path("tutor/placement", placement.PlacementView.as_view()),
    path('me/payments', views.PaymentsView.as_view()),
    path('me/cards', views.CardsView.as_view()),
    path('me/cards/<str:card_id>', views.CardDetailView.as_view()),
    path('tutor/finance', views.FinanceView.as_view()),
    path('tutor/payout', views.PayoutView.as_view()),
]

# The test checkout is not an endpoint of the running site, even under DEBUG.
if settings.TESTING:
    urlpatterns += [
        path("tutor/placement/mock", placement.MockCheckoutView.as_view()),
        path("tutor/placement/mock/<str:order_id>", placement.MockCheckoutView.as_view()),
    ]
