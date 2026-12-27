"""Look v2: a look as a typed decision (subject, moves, stakes, surface, timeout) that still writes the board's answer.

A look row on the Council Board is a loose dict. `Look.from_row` reads one into this model and `Look.to_row` writes the
same dict back, so the page, the chat card and a game hall can all read one record. `answer_doc` is a port of
`answerBody` in src/lib/board/look-app/view.ts: the answer document it returns is the one the board saves today.
Source: records/looks-as-play-wake-001, sections 4 and 7.2.
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .provenance import STRICT, canonical_json

MOVES = ("claude_takes_it", "steer", "compost")
Move = Literal["claude_takes_it", "steer", "compost"]

# Spec section 5's fixed stall reasons and what is worth keeping (the board's `CD_STALLS` and `DR_KEEP`).
STALLS: dict[str, str] = {
    "missing_context": "Missing context", "wrong_mechanic": "Wrong mechanic", "lost_charge": "Lost charge",
    "superseded": "Superseded by another project", "too_big": "Too big for one card",
    "blocked_outside": "Blocked by something outside the work",
}
KEEP: dict[str, str] = {"idea": "The idea", "research": "The research", "look": "The look", "nothing": "Nothing"}

EdgeKind = Literal["blocks", "serves", "supersedes", "answers", "built_by", "parent", "posted_in", "cites", "inherits"]
Surface = Literal["chat", "game_hall", "ledger"]
Latency = Literal["minutes", "hours", "days"]
# On timeout: hold = nothing changes and the look stays open; ask_again = re-raise it one surface up; compost = file it
# as composted; apply_recommended = take the recommended move. Silence never approves money, public posts, invites or
# permissions (board-eye-retune), so a look with any `sensitive` mark may not use apply_recommended.
OnTimeout = Literal["hold", "ask_again", "compost", "apply_recommended"]
Sensitive = Literal["money", "public_post", "invite", "permission"]

# Wendell, 2026-12-18 (chat ruling): "I can handle those questions here. Putting them on the board is increasingly not
# a deft use of my attention an energy." Chat is the default surface for any question to him, whatever its latency. A
# board row (the ledger) is made only when he asks to keep a record; the game hall is opt-in, for a look that can wait.
SURFACE_BY_LATENCY: dict[str, Surface] = {"minutes": "chat", "hours": "chat", "days": "chat"}
CHAT_VIA = "chat"

_URL = re.compile(r"^(https://|data:image/|/)")
_LOOK_ID = re.compile(r"-look-\d+$")

# Row keys this model types. Every other key of a row rides in `extras`, so a round trip loses nothing.
_TYPED = {
    "q", "kind", "look", "lookTitle", "title", "why", "why_you", "href", "still", "picture_text", "where", "options",
    "recommended", "max", "links", "supersedes", "parent", "faces", "list", "pass", "lane", "then", "timeout", "surface",
    "sensitive", "latency",
}


class Edge(BaseModel):
    """What this look unblocks or serves: a graph edge from the look to another node (`council:ticket:<id>`)."""
    model_config = STRICT
    kind: EdgeKind
    to: str = Field(min_length=1)


class Subject(BaseModel):
    """The thing the look is about. `href` is the playable ref and comes first; `still` is the picture on the card."""
    model_config = STRICT
    href: str = ""
    still: str = ""
    picture_text: str | tuple[str, ...] = ""
    where: str = ""
    more_links: tuple[str, ...] = ()  # plain URL links some rows carry beside their typed edges

    @model_validator(mode="after")
    def _urls(self) -> "Subject":
        for u in (self.href, self.still, *self.more_links):
            if u and not _URL.match(u):
                raise ValueError(f"{u!r} is not an https link, data:image or board path")
        return self


class Option(BaseModel):
    model_config = STRICT
    v: str = Field(min_length=1)
    label: str = ""
    c: str = ""  # what happens if chosen
    then: str = ""


class Timeout(BaseModel):
    """When he must answer by, and what the board does if he does not."""
    model_config = STRICT
    at: datetime | None = None
    on_timeout: OnTimeout = "hold"


class Look(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1)
    ask: str = Field(min_length=1)
    title: str = ""
    why: str = ""
    why_you: str = ""
    subject: Subject
    moves: tuple[Option, ...] = Field(min_length=1)
    recommended: str | None = None
    max_choices: int = Field(default=1, ge=1)
    stakes: tuple[Edge, ...] = ()
    supersedes: tuple[str, ...] = ()
    parent: str | None = None
    faces: tuple[str, ...] = ()
    deck: str | None = None
    pass_id: str | None = None
    lane: str | None = None
    then: str = ""
    surface: Surface = "chat"
    latency: Latency = "minutes"
    sensitive: tuple[Sensitive, ...] = ()
    timeout: Timeout = Timeout()
    flagged_look: bool = True  # row carried `look: true`; false when the id alone (-look-N) marked it
    extras: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _checks(self) -> "Look":
        vs = [m.v for m in self.moves]
        if len(set(vs)) != len(vs):
            raise ValueError("option values must be unique")
        if self.recommended is not None and self.recommended not in vs:
            raise ValueError(f"recommended {self.recommended!r} is not one of the options")
        if not (self.subject.href or self.subject.still):
            raise ValueError("a look needs a subject: a playable href or a still")
        if self.id in self.supersedes or (self.parent and self.parent == self.id):
            raise ValueError("a look cannot supersede or descend from itself")
        if self.sensitive and self.timeout.on_timeout == "apply_recommended":
            raise ValueError("silence never approves money, public posts, invites or permissions")
        if self.timeout.on_timeout == "apply_recommended" and self.recommended is None:
            raise ValueError("apply_recommended needs a recommended option")
        if self.surface == "game_hall" and self.latency == "minutes":
            raise ValueError("a game hall look can wait hours or days, not minutes")
        return self

    @property
    def compost_option(self) -> str:
        return next((m.v for m in self.moves if re.search("compost", m.label, re.I)), "")

    @classmethod
    def from_row(cls, row_id: str, row: dict[str, Any]) -> "Look":
        """Read a board row. Raises ValueError (or pydantic's subclass of it) with the reason it is not a look."""
        if row.get("kind") != "questions" or not (row.get("look") is True or _LOOK_ID.search(row_id)):
            raise ValueError(f"{row_id} is a board row but not a look (no look flag, no -look-N id)")
        links = row.get("links") or []
        edges = [Edge(**x) for x in links if isinstance(x, dict)]
        urls = tuple(x for x in links if isinstance(x, str))
        faces = row.get("faces")
        t = row.get("timeout") or {}
        return cls(
            id=row_id, ask=row.get("q", ""), title=row.get("lookTitle") or row.get("title") or "",
            why=row.get("why", ""), why_you=row.get("why_you", ""),
            subject=Subject(href=row.get("href", ""), still=row.get("still", ""),
                            picture_text=_tup(row.get("picture_text", "")), where=row.get("where", ""), more_links=urls),
            moves=tuple(Option(**o) for o in row.get("options") or ()), recommended=row.get("recommended"),
            max_choices=row.get("max", 1), stakes=tuple(edges), supersedes=tuple(row.get("supersedes") or ()),
            parent=row.get("parent"), faces=tuple(faces) if isinstance(faces, list) else (), deck=row.get("list"),
            pass_id=row.get("pass"), lane=row.get("lane"), then=row.get("then", ""),
            surface=row.get("surface", "chat"), latency=row.get("latency", "minutes"),
            sensitive=tuple(row.get("sensitive") or ()), timeout=Timeout(**t),
            flagged_look=row.get("look") is True,
            extras={k: v for k, v in row.items() if k not in _TYPED},
        )

    def to_row(self) -> dict[str, Any]:
        """The board row, as the board stores it. Keys the row never had are not added."""
        row: dict[str, Any] = {**self.extras, "q": self.ask, "kind": "questions"}
        if self.flagged_look:
            row["look"] = True
        for key, val in (("lookTitle", self.title), ("why", self.why), ("why_you", self.why_you), ("href", self.subject.href),
                         ("still", self.subject.still), ("where", self.subject.where), ("then", self.then)):
            if val:
                row[key] = val
        pt = self.subject.picture_text
        if pt:
            row["picture_text"] = list(pt) if isinstance(pt, tuple) else pt
        row["options"] = [{k: v for k, v in o.model_dump().items() if v or k == "v"} for o in self.moves]
        if self.recommended is not None:
            row["recommended"] = self.recommended
        if self.max_choices > 1:
            row["max"] = self.max_choices
        links = [e.model_dump() for e in self.stakes] + list(self.subject.more_links)
        if links:
            row["links"] = links
        for key, val in (("supersedes", list(self.supersedes)), ("parent", self.parent), ("faces", list(self.faces)),
                         ("list", self.deck), ("pass", self.pass_id), ("lane", self.lane)):
            if val:
                row[key] = val
        if self.surface != "chat":
            row["surface"] = self.surface
        if self.latency != "minutes":
            row["latency"] = self.latency
        if self.sensitive:
            row["sensitive"] = list(self.sensitive)
        if self.timeout != Timeout():
            row["timeout"] = self.timeout.model_dump(mode="json", exclude_defaults=True)
        return row

    @property
    def sha256(self) -> str:
        import hashlib
        return hashlib.sha256(canonical_json(self.model_dump(mode="json")).encode()).hexdigest()


def _tup(v: Any) -> Any:
    return tuple(v) if isinstance(v, list) else v


class Answer(BaseModel):
    """The `questions/<id>` document one move saves. Same keys as the board's `drAnswer` (view.ts `answerBody`)."""
    model_config = STRICT
    choice: str
    steer: str
    choices: tuple[str, ...] | None = None
    savedAt: str
    via: str

    def doc(self) -> dict[str, Any]:
        d = self.model_dump(exclude_none=True)
        return {**d, "choices": list(self.choices)} if self.choices else d


class MoveInput(BaseModel):
    model_config = STRICT
    move: str
    choice: str = ""
    choices: tuple[str, ...] = ()
    note: str = ""
    stall: str = ""
    keep: tuple[str, ...] = ()


def answer_doc(look: Look, inp: MoveInput, via: str, now: datetime) -> Answer:
    """Port of answerBody. Raises ValueError with the sentence the board shows when the move is refused."""
    if inp.move not in MOVES:
        raise ValueError("move is claude_takes_it, steer or compost")
    note = inp.note.strip()[:2000]
    saved = now.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    known = {m.v: m for m in look.moves}
    label = lambda v: _plain(known[v].label) or v if v in known else v  # noqa: E731
    if inp.move == "claude_takes_it":
        if not look.recommended:
            raise ValueError(f"{look.id} names no recommended option, so Claude Takes It has nothing to take")
        return Answer(choice=look.recommended, steer="", savedAt=saved, via=via)
    if inp.move == "steer":
        many = [c for c in (x.strip() for x in inp.choices) if c]
        choices = many[: look.max_choices] if look.max_choices > 1 else []
        choice = inp.choice.strip() or (choices[0] if choices else "")
        for c in [choice, *choices]:
            if c and c not in known:
                raise ValueError(f"{c} is not one of this look's options")
        if not choice and not note:
            raise ValueError("Steer needs a way picked or a note")
        steer = note or f"Steer: {'; '.join(label(c) for c in (choices or [choice]))}."
        return Answer(choice=choice, steer=steer, choices=tuple(choices) or None, savedAt=saved, via=via)
    if inp.stall not in STALLS:
        raise ValueError("Compost needs why it stalled: one of " + ", ".join(STALLS))
    keep = [KEEP[k] for k in inp.keep if k in KEEP]
    steer = f"Compost. Stalled: {STALLS[inp.stall]}." + (f" Keep: {', '.join(keep).lower()}." if keep else "")
    steer += f" Note: {note}" if note else ""
    return Answer(choice=look.compost_option, steer=steer, savedAt=saved, via=via)


def _plain(label: str) -> str:
    s = re.sub(r"\s*\(recommended\)\s*", "", label, flags=re.I).strip()
    s = re.sub(r"^[A-Z]\.\s*", "", s)
    return re.sub(r"^Claude takes it:\s*", "", s, flags=re.I).strip()


def surface_for(latency: Latency, keep_record: bool = False) -> Surface:
    """Chat unless he asked to keep a record, in which case the ledger (a board row) carries it as well."""
    return "ledger" if keep_record else SURFACE_BY_LATENCY[latency]


def chat_ruling(look: Look, text: str, now: datetime, choice: str = "") -> Answer:
    """His chat answer to a look, recorded as his ruling in the same `questions/<id>` document a board move writes.

    `choice` is the option the answer picks, when it picks one; the words he wrote are kept whole in `steer`, never
    reworded (AGENTS.md: never alter his quoted words). Raises ValueError for empty text or an unknown option.
    """
    words = text.strip()
    if not words:
        raise ValueError("a chat ruling needs his words")
    if choice and choice not in {m.v for m in look.moves}:
        raise ValueError(f"{choice} is not one of this look's options")
    saved = now.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return Answer(choice=choice, steer=words, savedAt=saved, via=CHAT_VIA)
