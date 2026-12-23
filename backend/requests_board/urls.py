from django.urls import path

from . import views
from .saved_search import SavedSearchView

urlpatterns = [
    path('tutor/saved-searches', SavedSearchView.as_view()),
    path('requests', views.RequestsView.as_view()),
    path('me/requests', views.MyRequestsView.as_view()),
    path('requests/<str:request_id>', views.RequestDetailView.as_view()),
    path('requests/<str:request_id>/renew', views.RenewRequestView.as_view()),
    path('requests/<str:request_id>/close', views.CloseRequestView.as_view()),
    path('requests/<str:request_id>/responses', views.ResponsesView.as_view()),
    path('requests/<str:request_id>/responses/<str:response_id>/accept', views.AcceptResponseView.as_view()),
    path('me/responses', views.MyResponsesView.as_view()),
]
