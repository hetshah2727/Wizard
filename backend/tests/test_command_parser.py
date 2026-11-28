import pytest

from intelligence.command_parser import parse_command
from intelligence.schemas import AnnotationType, Intent

WAKE = ["hey visual"]


@pytest.mark.parametrize(
    "text,intent,target,shape",
    [
        ("Capture this screen.", Intent.CAPTURE_SCREEN, None, None),
        ("This button should be green.", Intent.ANNOTATE_ELEMENT, "button", AnnotationType.RECTANGLE),
        ("Circle the login button.", Intent.ANNOTATE_ELEMENT, "login button", AnnotationType.CIRCLE),
        ("This input field is too small.", Intent.ANNOTATE_ELEMENT, "input field", AnnotationType.RECTANGLE),
        ("The heading should be bigger.", Intent.ANNOTATE_ELEMENT, "heading", AnnotationType.RECTANGLE),
        ("Highlight this section.", Intent.HIGHLIGHT_REGION, "section", AnnotationType.HIGHLIGHT),
        ("This component has incorrect spacing.", Intent.ANNOTATE_ELEMENT, "component", AnnotationType.HIGHLIGHT),
        ("Add a comment here saying this section is broken.", Intent.ADD_COMMENT, "section", AnnotationType.CALLOUT),
        ("Save this report.", Intent.SAVE_REPORT, None, None),
        ("cancel", Intent.CANCEL, None, None),
    ],
)
def test_spec_commands(text, intent, target, shape):
    cmd = parse_command(text, WAKE)
    assert cmd.intent == intent
    assert cmd.target == target
    if shape:
        assert cmd.annotation_type == shape


def test_acceptance_command():
    cmd = parse_command("Hey Visual, capture this screen and circle the login button. It should be green.", WAKE)
    assert cmd.intent == Intent.ANNOTATE_ELEMENT
    assert cmd.target == "login button"
    assert cmd.annotation_type == AnnotationType.CIRCLE and cmd.shape_explicit
    assert cmd.requires_capture
    assert cmd.requested_change == "Change the login button colour to green"
    assert cmd.comment == "The login button should be green."


def test_spec_example_comment():
    cmd = parse_command("Capture this screen. I want this button's colour to be green.", WAKE)
    assert cmd.comment == "This button's colour has to be green."
    assert cmd.deictic


def test_hinglish():
    cmd = parse_command("is button ka color hara hona chahiye", WAKE)
    assert cmd.target == "button"
    assert cmd.requested_change == "Change the button colour to green"


def test_explicit_comment_text():
    cmd = parse_command("add a comment saying the footer overlaps the content", WAKE)
    assert cmd.intent == Intent.ADD_COMMENT
    assert cmd.comment == "The footer overlaps the content."


@pytest.mark.parametrize("text,intent", [
    ("Yes, save it.", Intent.SAVE_REPORT), ("Yes please.", Intent.SAVE_REPORT), ("Okay, save.", Intent.SAVE_REPORT),
    ("No thanks.", Intent.DISMISS), ("That's all.", Intent.DISMISS), ("Never mind.", Intent.DISMISS),
    ("discard this draft", Intent.CANCEL), ("no, circle the signup link instead", Intent.ANNOTATE_ELEMENT),
])
def test_conversational_replies(text, intent):
    assert parse_command(text, WAKE).intent == intent


def test_answers_to_should_i_save():
    # the agent asks "Should I save the report?": yes saves, a negated save never does
    for yes in ("yes", "yeah save it", "sure", "save the report"):
        assert parse_command(yes, WAKE).intent == Intent.SAVE_REPORT, yes
    for no in ("no", "don't save it", "do not save this report", "no need to save it", "no don't save it"):
        assert parse_command(no, WAKE).intent == Intent.DISMISS, no
    assert parse_command("don't save it, discard it", WAKE).intent == Intent.CANCEL
