from django.urls import path

from . import guest, views

urlpatterns = [
    path('assistant/guest/messages', guest.GuestMessagesView.as_view()),
    path('assistant/status', views.StatusView.as_view()),
    path('assistant/threads', views.ThreadsView.as_view()),
    path('assistant/threads/<str:thread_id>', views.ThreadView.as_view()),
    path('assistant/threads/<str:thread_id>/messages', views.MessagesView.as_view()),
    path('assistant/threads/<str:thread_id>/photo', views.PhotoView.as_view()),
    path('assistant/threads/<str:thread_id>/photo/<str:job_id>', views.PhotoStatusView.as_view()),
    path('assistant/threads/<str:thread_id>/request', views.ThreadRequestView.as_view()),
    path('assistant/lesson-plan', views.LessonPlanView.as_view()),
]
