"""Preview comparison v1: latest published vote per confirmed account, never join by name."""
from dataclasses import dataclass
from .models import Review

@dataclass(frozen=True)
class VoteComparison:
    reviews: int
    votes: int
    unlinked: int
    old_rating: float | None
    proposed_rating: float | None

def voice(lesson_author,chat_author,seen):
    identity=lesson_author or chat_author
    if identity is None or (lesson_author and chat_author and lesson_author!=chat_author):return 'unknown'
    if identity in seen:return 'archived'
    seen.add(identity)
    return 'current'

def comparison(tutor_id):
    known=set()
    records=votes=old_sum=total=unlinked=0
    rows=(Review.objects.filter(status='published',tutor_id=tutor_id)
          .order_by('-created_at','-pk')
          .values_list('lesson__student_id','conversation__student_id','rating'))
    for lesson_author,chat_author,rating in rows.iterator(chunk_size=256):
        records+=1
        old_sum+=rating
        weight=voice(lesson_author,chat_author,known)
        if weight=='unknown':unlinked+=1
        if weight!='current':continue
        votes+=1
        total+=rating
    return VoteComparison(records,votes,unlinked,round(old_sum/records,1) if records else None,
                          round(total/votes,1) if votes else None)
