from django.urls import path

from .attempt_history import AttemptHistoryView
from . import practice, study_results, topics, views, recommendations

urlpatterns = [
    path('learn/<slug:subject_key>/<slug:slug>/recommendation',recommendations.ShareTest.as_view()),
    path('learn/<slug:subject_key>/<slug:slug>/recommendation/<str:ref>',recommendations.RecommendedBy.as_view()),
    path('me/practice', practice.PracticeView.as_view()),
    path('me/study-attempts',AttemptHistoryView.as_view()),
    path('me/study-results', study_results.MyStudyResultsView.as_view()),
    path('me/study-results/<slug:subject_key>/<slug:slug>', study_results.CheckStudyResultView.as_view()),
    path("learn", topics.TopicsView.as_view()),
    path("learn/<slug:subject_key>/<slug:slug>", topics.TopicView.as_view()),
    path('lessons/<str:lesson_id>/record', views.LessonRecordView.as_view()),
    path('lessons/<str:lesson_id>/record/answer', views.RecordAnswerView.as_view()),
    path('lessons/<str:lesson_id>/record/review', views.RecordReviewView.as_view()),
    path('lessons/<str:lesson_id>/plan', views.LessonPlanSaveView.as_view()),
    path('me/learning-history', views.LearningHistoryView.as_view()),
    path('me/learning-summary', views.LearningSummaryView.as_view()),
    path('me/history-shares', views.HistorySharesView.as_view()),
    path('me/history-shares/<str:share_id>', views.HistoryShareRevokeView.as_view()),
    path('tutor/shared-history', views.SharedHistoryView.as_view()),
    path('tutor/ready', views.ReadyView.as_view()),
    path('ready-tutors', views.ReadyTutorsView.as_view()),
    path('tutor/materials', views.MyMaterialsView.as_view()),
    path('tutor/materials/<str:material_id>', views.MyMaterialView.as_view()),
    path('tutors/<str:tutor_id>/materials', views.TutorMaterialsView.as_view()),
]
