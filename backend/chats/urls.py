from django.urls import path

from . import entry, moderation, views
from .appointments import ChatAppointmentView
from .journey import StartJourney, DisplayedMilestone

urlpatterns = [
    path('conversations/<str:conversation_id>/appointment',ChatAppointmentView.as_view()),
    path('local-journeys/start',StartJourney.as_view()),
    path('local-journeys/value',DisplayedMilestone.as_view()),
    path('contact-entry', entry.RecordEntryVisit.as_view()),
    path('admin/chat-reports', moderation.ReportQueue.as_view()),
    path('admin/chat-reports/<str:report_id>', moderation.ReportDecision.as_view()),
    path("conversations/<str:conversation_id>/messages/<str:message_id>/image", views.ImageView.as_view()),
    path("conversations/<str:conversation_id>/read", views.ReadView.as_view()),
    path('me/conversations', views.ConversationsView.as_view()),
    path('conversations', views.ConversationsView.as_view()),
    path('conversations/<str:conversation_id>', views.ConversationView.as_view()),
    path('conversations/<str:conversation_id>/messages', views.MessagesView.as_view()),
    path('conversations/<str:conversation_id>/messages/<str:message_id>', views.MessageView.as_view()),
    path('conversations/<str:conversation_id>/report', views.ReportView.as_view()),
]
