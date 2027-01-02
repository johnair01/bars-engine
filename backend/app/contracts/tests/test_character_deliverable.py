import unittest
from pydantic import ValidationError

from backend.app.contracts.character_deliverable import CharacterManufacturingHandoff


def handoff():
    return {
        "character_id": "commons-librarian",
        "character_model_ref": "uaf:char-librarian@body",
        "source_bible_ref": "foundry-image-calrunia-character-v1-1-10a@3727e410",
        "views": [
            {"angle": angle, "image_sha256": str(i) * 64, "pose": "t-pose", "character_revision": "librarian-002"}
            for i, angle in enumerate(("front", "left", "back", "right-three-quarter"), 1)
        ],
        "texture_refs": ["uaf:tex-librarian-albedo@revision"],
        "required_accessories": ["satchel", "index-tool", "method-card"],
        "accessories": [
            {"name": name, "model_ref": f"uaf:prop-librarian-{name}@revision", "attachment_socket": "hand-or-hip"}
            for name in ("satchel", "index-tool", "method-card")
        ],
    }


CHANGES = [
    lambda h: h["views"].pop(),
    lambda h: h["views"][1].update(image_sha256=h["views"][0]["image_sha256"]),
    lambda h: h["views"][1].update(pose="a-pose"),
    lambda h: h["texture_refs"].clear(),
    lambda h: h["accessories"][0].update(model_ref=h["character_model_ref"]),
    lambda h: h["accessories"].pop(),
]


class CharacterDeliverableTest(unittest.TestCase):
    def test_complete_handoff(self):
        self.assertEqual(CharacterManufacturingHandoff.model_validate(handoff()).character_id, "commons-librarian")

    def test_missing_view_texture_pose_or_independent_prop_refused(self):
        for change in CHANGES:
            with self.subTest(change=change):
                data = handoff()
                change(data)
                with self.assertRaises(ValidationError):
                    CharacterManufacturingHandoff.model_validate(data)
