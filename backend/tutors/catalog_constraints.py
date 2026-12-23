"""Hard lesson constraints apply before catalogue ranking and pagination."""
from django.db import connection
from django.db.models import F,Value
from rest_framework import serializers
from core.expressions import ArrayIncludes
from .serializers import TutorQueryIn


class CatalogQuery(TutorQueryIn):
    durationMin=serializers.IntegerField(min_value=15,max_value=240,required=False)
    lessonFormat=serializers.ChoiceField(choices=('online','in_person'),required=False)
    lessonBudgetMax=serializers.IntegerField(min_value=0,max_value=1000000,required=False)

    def validate(self,data):
        data=super().validate(data)
        if 'lessonBudgetMax' in data and 'durationMin' not in data:
            raise serializers.ValidationError('Для бюджета за занятие выберите длительность.')
        return data


def constrain(items,q):
    chosen=q.get('lessonFormat')
    if chosen: items=items.filter(lesson_format__in=(chosen,'both'))
    duration=q.get('durationMin')
    if duration is not None:
        if connection.vendor=='postgresql':
            items=items.filter(durations__contains=[duration])
        else:
            items=items.filter(ArrayIncludes(F('durations'), Value(duration)))
        if 'lessonBudgetMax' in q:
            # For non-negative whole roubles: round_half_up(rate * duration / 60) <= ceiling.
            items=items.alias(duration_cost_numerator=F('student_amount')*duration).filter(duration_cost_numerator__lte=q['lessonBudgetMax']*60+29)
    return items
