"""Deterministic voice-command understanding.

Bug-report commands are short and formulaic, so plain rule-based parsing is
fast, offline, predictable and good enough. Anything the rules cannot pin down
(e.g. which element "this" refers to) is resolved later by the vision model,
which receives both the raw transcript and this structured command.
"""

from __future__ import annotations

import re

from intelligence.schemas import AnnotationType, Intent, ParsedCommand

# --------------------------------------------------------------------------- vocabulary
UI_NOUNS = sorted(
    {
        "input field", "text field", "search bar", "search box", "search field", "nav bar",
        "navigation bar", "navigation menu", "text box", "check box", "radio button",
        "drop down", "dropdown", "menu item", "side bar", "sidebar", "navbar", "tab bar",
        "button", "link", "icon", "input", "field", "heading", "header", "title", "subtitle",
        "text", "label", "image", "logo", "section", "card", "menu", "footer", "form", "modal",
        "dialog", "popup", "pop up", "checkbox", "table", "component", "banner", "tab", "panel",
        "area", "toolbar", "avatar", "badge", "list", "row", "column", "textbox", "paragraph",
        "container", "grid", "element", "spinner", "loader", "chart", "graph", "slider", "toggle",
        "switch", "tooltip", "placeholder", "picture", "thumbnail", "carousel", "breadcrumb",
        "pagination", "hero", "widget", "box", "message", "notification", "alert", "toast",
        "error message", "price", "caption", "region", "block", "divider", "cta", "dashboard", "background",
        "theme", "invoice", "date picker", "dropdown menu",
    },
    key=lambda s: -len(s),  # longest match first ("input field" before "field")
)
REGION_NOUNS = {"section", "area", "component", "panel", "container", "region", "block", "grid",
                "hero", "widget", "card", "form", "table", "sidebar", "side bar", "footer", "header"}

COLOURS = [
    "red", "green", "blue", "yellow", "orange", "purple", "pink", "black", "white", "grey", "gray",
    "brown", "teal", "cyan", "magenta", "violet", "indigo", "navy", "maroon", "gold", "silver",
    "beige", "lime", "olive", "turquoise", "dark blue", "light blue", "dark green", "light green",
    "dark gray", "light gray", "dark grey", "light grey",
]
COLOUR_RE = re.compile(
    r"(#[0-9a-f]{3,8}\b|\b(?:" + "|".join(sorted((re.escape(c) for c in COLOURS), key=len, reverse=True)) + r")\b)"
)

STOP_MODIFIERS = {
    "the", "this", "that", "a", "an", "my", "our", "your", "its", "their", "these", "those", "and",
    "or", "circle", "highlight", "mark", "box", "outline", "select", "to", "of", "on", "in", "at",
    "for", "with", "is", "are", "should", "be", "i", "want", "please", "make", "change", "add",
    "comment", "here", "there", "saying", "capture", "screen", "it", "point", "arrow", "annotate",
    "around", "draw", "put", "note", "so", "then", "also", "now", "hey", "visual", "colour", "color",
    "whole", "entire", "has", "have", "too", "says", "labeled", "labelled", "called", "named",
}

HINGLISH = [
    (r"\bhona chahiye\b", "should be"), (r"\bhone chahiye\b", "should be"),
    (r"\bchahiye\b", "should be"), (r"\bkarna hai\b", ""), (r"\bkar do\b", ""), (r"\bkaro\b", ""),
    (r"\bis ko\b|\bisko\b|\biska\b|\biski\b", "this"), (r"\byeh\b|\bye\b", "this"),
    (r"\b(waala|wala|wali|waali)\b", ""), (r"\b(ka|ki|ke) (colou?r)\b", r"\2"),
    (r"\b(bada|badaa|bara)\b", "bigger"), (r"\b(chhota|chota|chhotaa)\b", "smaller"),
    (r"\b(kharab|theek nahi|thik nahi|toota)\b", "broken"), (r"\bhara\b", "green"),
    (r"\b(laal|lal)\b", "red"), (r"\b(neela|nila)\b", "blue"), (r"\b(peela|pila)\b", "yellow"),
    (r"\bsafed\b", "white"), (r"\bkaala\b", "black"), (r"\bscreen capture\b", "capture screen"),
    (r"\bscreenshot lo\b|\bscreenshot le lo\b", "take a screenshot"), (r"\bsave kar\w*\b", "save"),
]

CAPTURE_RE = re.compile(
    r"\b(capture|screenshot|screen ?shot|snapshot|snap|grab)\b(?:\s+(?:of\s+)?(?:this|the|my|a)?\s*(?:screen|page|tab|window|view|ui))?"
    r"|\btake (?:a |another |new )?(?:screen ?shot|picture|snapshot)(?:\s+of\s+(?:this|the)\s+(?:screen|page|tab))?"
)
SAVE_RE = re.compile(
    r"^(?:(?:ok(?:ay)?|yes|yeah|yep|sure|great|perfect|looks good)[ ,.!]+)*(?:please\s+)?(?:save|submit|finali[sz]e|confirm)\b"
    r"|^(?:yes|yeah|yep|sure)[ ,.!]*(?:please)?[ .!]*$"
    r"|\b(?:save|submit|finali[sz]e)\s+(?:this|the|that|my)?\s*(?:bug\s*)?(?:report|bug|it|draft|screenshot|annotation)s?\b"
)
# "don't save it" answers "should I save the report?" with NO: it must never match SAVE_RE's "save it"
NEGATED_SAVE_RE = re.compile(
    r"\b(?:don'?t|dont|do not|no need to|not|never|shouldn'?t|won'?t)\s+(?:\w+\s+)?(?:save|submit|finali[sz]e)\b"
)
DISMISS_RE = re.compile(
    r"^(?:no|nope|nah|nothing|not now|no thanks?|no thank you|that'?s (?:it|all)|i'?m done|all good|"
    r"never ?mind|leave it|keep it)\b"
)
CANCEL_RE = re.compile(
    r"\b(cancel|discard|never ?mind|scrap (?:this|that|it)|delete (?:this|the) (?:draft|report)|start over)\b"
)
_MARK_WORDS = r"(?:circles?|marks?|markings?|annotations?|box(?:es)?|highlights?|arrows?|outlines?|rectangles?)"
REDO_RE = re.compile(
    r"\b(?:re-?do|re-?draw|re-?mark|re-?circle|fix|correct|adjust|re-?place)\s+(?:the|this|that|those|these|your|my|all)?\s*"
    r"(?:the\s+)?" + _MARK_WORDS + r"\b"
    r"|\b" + _MARK_WORDS + r"\s+(?:are|is)\s+(?:in\s+the\s+|at\s+the\s+)?(?:wrong|off|misplaced|not\s+(?:right|correct|accurate|aligned))\b"
    r"|\b(?:wrong|incorrect)\s+(?:place|spot|position|area)s?\b"
    r"|\bnot\s+(?:in|at|on)\s+(?:the\s+)?(?:right|correct|perfect|exact)\s+(?:place|spot|position|area)s?\b"
    r"|\b(?:circle|mark)\s+(?:it|them)\s+(?:again|properly|correctly|accurately)\b"
)
COMMENT_RE = re.compile(r"\b(?:add|put|write|leave|insert)\s+(?:a\s+)?(?:comment|note|remark)\b|\bcomment\s+(?:here|saying|that)\b")
EXPLICIT_COMMENT_RE = re.compile(
    r"(?:saying|that says|which says|with the text|stating|reading|comment(?:ing)?\s*:)\s+[\"']?(?P<c>.+?)[\"']?\s*$"
)
VERB_TARGET_RE = re.compile(
    r"\b(?:circle|encircle|highlight|mark|outline|box|point (?:to|at)|select|annotate|draw (?:a \w+ )?around|"
    r"arrow (?:to|at)|number)\s+(?:the|this|that|a|an|these|those)?\s*(?P<t>[a-z0-9' -]{2,60}?)"
    r"(?=\s+(?:and|because|it|which|that|so|should|is|are|has|in|on)\b|[,.;!?]|$)"
)
LABEL_RE = re.compile(r"\b(?:labell?ed|called|named|that says|with text)\s+[\"']?(?P<l>[a-z0-9 ]{1,40}?)[\"']?(?=[,.;!?]|\s+(?:and|is|should|it)\b|$)")

CHANGE_RE = re.compile(
    r"\b(should|must|needs? to|has to|have to|ought to|want\b.*\bto be|make (?:it|this|that|the)|change|is too|are too|"
    r"looks?|has (?:an? )?(?:incorrect|wrong|bad|weird|inconsistent|extra|no)|is (?:broken|misaligned|wrong|incorrect|"
    r"not working|overlapping|cut off|missing|blurry|off|cropped|hidden|invisible|truncated|clipped)|bigger|smaller|"
    r"larger|wider|narrower|taller|shorter|bold|colou?r|spacing|padding|margin|align|broken|not working|overflow|"
    r"overlap|font|increase|decrease|reduce|move|remove|replace|rename|instead|don'?t want|do not want|"
    r"don'?t need|do not need|not needed|unnecessary|get rid of|delete|hide|shouldn'?t|should not|ugly|"
    r"confusing|wrong|incorrect|misaligned|missing|typo|spelling|change|update|swap|add)\b"
)

_SPACE_RE = re.compile(r"\s+")


def _clean(text: str) -> str:
    text = text.lower().replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    text = text.replace("color", "colour")
    text = re.sub(r"^is\b(?=\s+[a-z ]+?\s+(?:ka|ki|ke|ko)\b)", "this", text)  # Hinglish "is" = "this"
    for pat, rep in HINGLISH:
        text = re.sub(pat, rep, text)
    return _SPACE_RE.sub(" ", text).strip()


def _looks_hinglish(text: str) -> bool:
    t = text.lower()
    return any(re.search(pat, t) for pat, _ in HINGLISH[:12])


def _strip_wake(text: str, wake_phrases: list[str]) -> str:
    for p in wake_phrases:
        text = re.sub(r"^\W*" + re.escape(p) + r"\b[\s,.!?]*", "", text)
    return text


def _sentence_case(s: str) -> str:
    s = s.strip(" ,;")
    if not s:
        return s
    s = s[0].upper() + s[1:]
    s = re.sub(r"\bi\b", "I", s)
    return s if s[-1] in ".!?" else s + "."


def _find_target(text: str) -> tuple[str | None, bool]:
    """Return (target noun phrase, deictic?)."""
    probe = CAPTURE_RE.sub(" ", text)
    probe = probe.replace("'s", "")
    # "box the password field" / "mark this card": the shape word is a verb here, not the element
    probe = re.sub(r"\b(?:box|circle|highlight|mark|outline|number|frame)\s+(?=(?:the|this|that|a|an|these|those|my)\b)",
                   " ", probe)
    tokens = re.findall(r"[a-z0-9#'-]+", probe)
    joined = " ".join(tokens)

    best: tuple[int, str] | None = None
    for noun in UI_NOUNS:
        m = re.search(r"\b" + re.escape(noun) + r"s?\b", joined)
        if m and (best is None or m.start() < best[0]):
            best = (m.start(), noun)
    if best is not None:
        start, noun = best
        before = joined[:start].split()
        modifiers: list[str] = []
        deictic = False
        for w in reversed(before):
            if w in STOP_MODIFIERS or COLOUR_RE.fullmatch(w):
                deictic = w in {"this", "that", "these", "those"}
                break
            modifiers.insert(0, w)
            if len(modifiers) >= 3:
                break
        target = " ".join(modifiers + [noun])
        label = LABEL_RE.search(joined[start:])
        if label:
            target = f"{target} labelled '{label.group('l').strip()}'"
        if not modifiers and not label:
            deictic = deictic or bool(re.search(r"\b(this|that|here)\b", joined))
        return target, deictic

    m = VERB_TARGET_RE.search(probe)
    if m:
        t = m.group("t").strip(" '-")
        t = re.sub(r"^(?:the|this|that|a|an)\s+", "", t)
        if t and t not in {"it", "this", "that", "here", "there", "screen"}:
            return t, False
    deictic = bool(re.search(r"\b(this|that|here)\b", probe))
    return None, deictic


def _shape(text: str, target: str | None, intent_hint: Intent | None) -> tuple[AnnotationType, bool]:
    """Return (shape, explicitly_requested)."""
    probe = text
    if target:
        probe = probe.replace(target, " ")
    for noun in ("text box", "check box", "search box", "radio button"):
        probe = probe.replace(noun, " ")
    rules = [
        (r"\b(circle|encircle|ring)\b", AnnotationType.CIRCLE),
        (r"\b(arrow|point (?:to|at))\b", AnnotationType.ARROW),
        (r"\bhighlight", AnnotationType.HIGHLIGHT),
        (r"\b(numbered|number|marker|pin)\b", AnnotationType.MARKER),
        (r"\b(rectangle|box|square|outline|frame)\b", AnnotationType.RECTANGLE),
    ]
    for pat, shape in rules:
        if re.search(pat, probe):
            return shape, True
    if intent_hint == Intent.ADD_COMMENT:
        return AnnotationType.CALLOUT, False
    if target and target.split(" labelled")[0].split()[-1] in REGION_NOUNS:
        return AnnotationType.HIGHLIGHT, False
    return AnnotationType.RECTANGLE, False


def _clauses(text: str) -> list[str]:
    parts = re.split(r"[.!?;]+|,\s*(?=(?:it|this|that|these|the|make|change|please|i)\b)"
                     r"|\s+and\s+(?=(?:it|this|that|these|the|make|change|please|i want|i'd like|also)\b)"
                     r"|\s+(?=it (?:should|must|needs|has to|is)\b)", text)
    return [p.strip(" ,") for p in parts if p and p.strip(" ,")]


def _requested_change(change_text: str, target: str | None) -> str:
    noun = target or "element"
    t = change_text
    colour = COLOUR_RE.search(t)
    if colour:
        prop = "colour"
        if re.search(r"\bbackground\b", t):
            prop = "background colour"
        elif re.search(r"\b(text|font) colou?r\b|\btext\b.*\bcolou?r\b", t):
            prop = "text colour"
        elif re.search(r"\bborder\b", t):
            prop = "border colour"
        return f"Change the {noun} {prop} to {colour.group(1)}"
    if re.search(r"\btoo (small|tiny|narrow|short|thin)\b|\b(bigger|larger|wider|taller|increase)\b", t):
        return f"Make the {noun} larger"
    if re.search(r"\btoo (big|large|wide|tall)\b|\b(smaller|narrower|shorter|reduce|decrease)\b", t):
        return f"Make the {noun} smaller"
    m = re.search(r"\b(spacing|padding|margin|margins|gap|alignment|aligned|align)\b", t)
    if m:
        kw = {"aligned": "alignment", "align": "alignment", "margins": "margin"}.get(m.group(1), m.group(1))
        return f"Fix the {kw} of the {noun}"
    if re.search(r"\b(broken|not working)\b", t):
        return f"Fix the broken {noun}"
    if re.search(r"\b(don'?t want|do not want|don'?t need|do not need|not needed|unnecessary|get rid of|"
                 r"remove|delete|hide)\b", t):
        return f"Remove the {noun}" if target else "Remove the highlighted element"
    return _sentence_case(_humanise_clause(t, target)).rstrip(".")


def _humanise_clause(clause: str, target: str | None) -> str:
    c = clause.strip()
    for _ in range(3):  # strip stacked fillers: "alright, so, please ..."
        c = re.sub(r"^(?:and|also|so|then|please|ok(?:ay)?|alright|all right|right|well|um+|uh+|hmm+|"
                   r"can you|could you)\b[\s,]*", "", c)
    c = re.sub(r"^(?:i want|i'd like|i would like|i need)\s+(.+?)\s+to be\s+", r"\1 has to be ", c)
    c = re.sub(r"^(?:i want|i'd like|i would like|i need)\s+(?:to\s+)?", "", c)
    if target:
        c = re.sub(r"^(?:it|this one)\b", f"the {target}", c)
        c = re.sub(r"\b(make|change|move|fix|resize|recolou?r)\s+it\b", rf"\1 the {target}", c)
    return c


# --------------------------------------------------------------------------- transcript hygiene
# Speech recognition sometimes mis-hears ordinary words as slurs/profanity; never store them verbatim.
_PROFANITY_RE = re.compile(
    r"\b(?:n[i1!]gg(?:er|a|ah|uh|az)s?|f+u+c+k+(?:ing|er|ed|s)?|sh[i1]t+(?:ty|s)?|b[i1]tch(?:es)?|c+u+n+t+s?|"
    r"(?:ass|arse)holes?|motherf\w*|wh[o0]res?|f[a@]gg?[o0]ts?|retards?)\b",
    re.IGNORECASE,
)


def mask_profanity(text: str) -> str:
    return _PROFANITY_RE.sub(lambda m: m.group(0)[0] + "*" * (len(m.group(0)) - 1), text)


_UI_NOUN_RE = re.compile(r"\b(?:" + "|".join(re.escape(n) for n in UI_NOUNS) + r")s?\b")


def focus_command(text: str, max_words: int = 25) -> tuple[str, bool]:
    """Long recordings often include background conversation. Keep only the sentences that
    look like instructions to the agent. Returns (text, was_trimmed)."""
    if len(text.split()) <= max_words:
        return text, False
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if s.strip()]

    def relevant(s: str) -> bool:
        t = _clean(s)
        return bool(CAPTURE_RE.search(t) or VERB_TARGET_RE.search(t) or SAVE_RE.search(t)
                    or CANCEL_RE.search(t) or COMMENT_RE.search(t)
                    or (_UI_NOUN_RE.search(t) and CHANGE_RE.search(t)))

    kept = [s for s in sentences if relevant(s)]
    if not kept:
        kept = sentences[-2:]  # nothing recognisable: the end of the utterance is the likeliest instruction
    focused = " ".join(kept)
    return focused, focused != text


def parse_command(text: str, wake_phrases: list[str] | None = None) -> ParsedCommand:
    raw = text.strip()
    t = _clean(raw)
    t = _strip_wake(t, wake_phrases or [])
    if not t:
        return ParsedCommand(intent=Intent.UNKNOWN, raw_text=raw)

    if DISMISS_RE.search(t) and len(t.split()) <= 5 and not CANCEL_RE.search(t.replace("never mind", "")):
        return ParsedCommand(intent=Intent.DISMISS, raw_text=raw)
    if CANCEL_RE.search(t) and len(t.split()) <= 6:
        return ParsedCommand(intent=Intent.CANCEL, raw_text=raw)
    if NEGATED_SAVE_RE.search(t) and len(t.split()) <= 8:
        return ParsedCommand(intent=Intent.DISMISS, raw_text=raw)  # keep the draft, don't save it

    wants_capture = bool(CAPTURE_RE.search(t))
    if REDO_RE.search(t) and not wants_capture:
        # "redo the circle, it's not in the right place": re-locate the existing marks precisely
        return ParsedCommand(intent=Intent.ANNOTATE_ELEMENT, redo=True, raw_text=raw)
    is_comment = bool(COMMENT_RE.search(t))

    # "save this report" — but not "capture this screen and save", which is annotate+save later
    if SAVE_RE.search(t) and not wants_capture and not is_comment and not VERB_TARGET_RE.search(t):
        return ParsedCommand(intent=Intent.SAVE_REPORT, raw_text=raw)

    explicit_comment = None
    m = EXPLICIT_COMMENT_RE.search(t)
    if m:
        explicit_comment = m.group("c").strip()
        t_wo_comment = t[: m.start()].strip()
    else:
        t_wo_comment = t

    target, deictic = _find_target(t_wo_comment)
    if target is None and explicit_comment:
        target, _ = _find_target(explicit_comment)
        deictic = True

    clauses = _clauses(t_wo_comment)
    change_clauses = []
    for c in clauses:
        c_probe = CAPTURE_RE.sub("", c).strip(" ,")
        c_probe = re.sub(r"^(?:and\s+)?(?:circle|highlight|mark|outline|box|point (?:to|at)|annotate|select)\b.*?(?:\band\b|$)", "", c_probe).strip(" ,")
        if c_probe and CHANGE_RE.search(c_probe):
            change_clauses.append(c_probe)
    change_text = " and ".join(change_clauses)

    if is_comment:
        intent = Intent.ADD_COMMENT
    elif target or change_text:
        intent = Intent.ANNOTATE_ELEMENT
    elif wants_capture:
        intent = Intent.CAPTURE_SCREEN
    elif len(t.split()) >= 3:
        intent = Intent.ANNOTATE_ELEMENT  # let the vision model resolve the referent
        deictic = True
    else:
        return ParsedCommand(intent=Intent.UNKNOWN, raw_text=raw)

    shape, shape_explicit = _shape(t_wo_comment, target, intent)
    if intent == Intent.ANNOTATE_ELEMENT and shape == AnnotationType.HIGHLIGHT and re.search(r"\bhighlight", t):
        intent = Intent.HIGHLIGHT_REGION

    requested_change = None
    comment = None
    if explicit_comment:
        comment = _sentence_case(explicit_comment)
        requested_change = comment.rstrip(".")
    if change_text:
        requested_change = _requested_change(change_text, target)
        comment = comment or _sentence_case(_humanise_clause(change_clauses[0], target))
        if len(change_clauses) > 1 and not explicit_comment:
            comment = " ".join(_sentence_case(_humanise_clause(c, target)) for c in change_clauses)
        if _looks_hinglish(raw) and not explicit_comment:
            comment = _sentence_case(requested_change)  # English summary reads better than mixed word order

    return ParsedCommand(
        intent=intent,
        target=target,
        requested_change=requested_change,
        annotation_type=shape,
        shape_explicit=shape_explicit,
        comment=comment,
        requires_capture=wants_capture,
        deictic=deictic,
        raw_text=raw,
    )
