from django.urls import path

from .profile_stats import ProfileStatsView
from .contact_preview import ContactPreviewView
from . import views
from .visibility import MyTutorVisibilityView

urlpatterns = [
    path("documents/<str:document_id>/file", views.DocumentFileView.as_view()),
    path('tutors', views.TutorListView.as_view()),
    path('tutors/<str:tutor_id>', views.TutorDetailView.as_view()),
    path('tutors/<str:tutor_id>/slots', views.TutorSlotsView.as_view()),
    path('tutor/profile/stats', ProfileStatsView.as_view()),
    path('tutor/profile/contacts', ContactPreviewView.as_view()),
    path('tutor/profile', views.MyProfileView.as_view()),
    path('tutor/profile/submit', views.SubmitProfileView.as_view()),
    path('tutor/profile/visibility', MyTutorVisibilityView.as_view()),
    path('tutor/schedule', views.WeekView.as_view()),
    path('tutor/schedule/exceptions', views.ExceptionsView.as_view()),
    path('tutor/schedule/exceptions/<str:date>', views.ExceptionDetailView.as_view()),
    path('tutor/photo', views.PhotoView.as_view()),
    path('tutor/documents/<str:document_id>/replace', views.DocumentReplaceView.as_view()),
    path('tutor/documents/<str:document_id>', views.DocumentDetailView.as_view()),
    path('tutor/documents', views.DocumentsView.as_view()),
]
