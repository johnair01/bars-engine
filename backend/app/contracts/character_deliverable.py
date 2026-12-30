"""Typed manufacturing handoff for a textured character and independently modeled props.

Concept pictures can propose a character. This contract describes the evidence needed
before a character model is treated as a production asset.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


STRICT = ConfigDict(extra="forbid", frozen=True)
View = Literal["front", "left", "back", "right-three-quarter"]


class TurnaroundView(BaseModel):
    model_config = STRICT
    angle: View
    image_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    pose: Literal["t-pose"]
    character_revision: str = Field(min_length=1)


class SeparateAccessory(BaseModel):
    model_config = STRICT
    name: str = Field(min_length=1)
    model_ref: str = Field(min_length=1)
    attachment_socket: str = Field(min_length=1)


class CharacterManufacturingHandoff(BaseModel):
    model_config = STRICT
    character_id: str = Field(min_length=1)
    character_model_ref: str = Field(min_length=1)
    source_bible_ref: str = Field(min_length=1)
    views: tuple[TurnaroundView, ...] = Field(min_length=4, max_length=4)
    texture_refs: tuple[str, ...] = Field(min_length=1)
    accessories: tuple[SeparateAccessory, ...]
    required_accessories: tuple[str, ...] = ()

    @model_validator(mode="after")
    def _complete_handoff(self) -> "CharacterManufacturingHandoff":
        if {v.angle for v in self.views} != {"front", "left", "back", "right-three-quarter"}:
            raise ValueError("four distinct front, left, back and right-three-quarter images required")
        if len({v.image_sha256 for v in self.views}) != 4:
            raise ValueError("four views must be separate image files")
        if len({v.character_revision for v in self.views}) != 1:
            raise ValueError("all views must depict the same character revision")
        if any(not ref.strip() for ref in self.texture_refs):
            raise ValueError("texture references must be nonempty")
        names = [a.name for a in self.accessories]
        if len(set(names)) != len(names) or not set(self.required_accessories).issubset(names):
            raise ValueError("each required accessory needs its own named model")
        refs = [self.character_model_ref, *(a.model_ref for a in self.accessories)]
        if len(refs) != len(set(refs)):
            raise ValueError("accessories must be separate model assets from the body and each other")
        return self
