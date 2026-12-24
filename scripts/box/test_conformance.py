import json, struct, unittest, zlib
import conformance as C

KEY = b"k" * 32


def glb(doc):
    j = json.dumps(doc).encode(); j += b" " * (-len(j) % 4)
    return b"glTF" + struct.pack("<II", 2, 12 + 8 + len(j)) + struct.pack("<I4s", len(j), b"JSON") + j


def png(w, h, f):
    raw = b"".join(b"\x00" + b"".join(bytes(f(x, y)) for x in range(w)) for y in range(h))
    ch = lambda k, d: struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")


DOC = {
    "asset": {"version": "2.0"},
    "accessors": [{"count": 300, "min": [-0.3, 0, -0.2], "max": [0.3, 1.8, 0.2]}, {"count": 900}],
    "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
    "materials": [{"pbrMetallicRoughness": {"roughnessFactor": 0.8, "metallicFactor": 0.0}}],
    "nodes": [{"name": "body-skeleton"}, {"name": "collar-socket-plane"}],
    "skins": [{"joints": [0, 1]}], "animations": [{"name": "walk"}],
}
CONTRACT = {"contract_id": "t", "version": 1, "rules": [
    {"kind": "budget", "key": "web", "surface": "web-3d", "triangles_max": 400},
    {"kind": "rig", "key": "seat", "skeleton": "body-skeleton", "head_socket": "collar-socket-plane", "required_clips": ["walk"]},
    {"kind": "dimension", "key": "size", "units": "m", "bounds": {"height": [1.5, 2.0]}},
    {"kind": "material", "key": "m", "shader_families": ["pbr"], "roughness": [0.5, 1], "metalness": [0, 0.1], "texture_px_max": 64},
]}
GREEN = lambda x, y: (40, 160, 60, 255)


def statuses(rec): return {r["kind"] + ":" + r["key"]: r["status"] for r in rec["results"]}


class Conformance(unittest.TestCase):
    def test_green_specimen_signs_ok(self):
        rec = C.run(CONTRACT, glb(DOC), key=KEY, now=5)
        self.assertTrue(rec["ok"], rec["results"]); self.assertEqual(rec["glbSha256"], C.sha256(glb(DOC)))
        body = {k: v for k, v in rec.items() if k != "mac"}
        import hmac; self.assertEqual(rec["mac"], hmac.new(KEY, C.canon(body), "sha256").hexdigest())
    def test_triangle_count_read_from_the_file(self):
        self.assertEqual(C.glb_facts(DOC)["triangles"], 300)
        d = json.loads(json.dumps(DOC)); d["accessors"][1]["count"] = 3000
        rec = C.run(CONTRACT, glb(d), key=KEY)
        self.assertFalse(rec["ok"]); self.assertEqual(statuses(rec)["budget:web"], "fail")
    def test_missing_head_socket_fails(self):
        d = json.loads(json.dumps(DOC)); d["nodes"][1]["name"] = "other"
        self.assertEqual(statuses(C.run(CONTRACT, glb(d), key=KEY))["rig:seat"], "fail")
    def test_height_out_of_bounds_fails(self):
        d = json.loads(json.dumps(DOC)); d["accessors"][0]["max"][1] = 3.0
        self.assertEqual(statuses(C.run(CONTRACT, glb(d), key=KEY))["dimension:size"], "fail")
    def test_palette_measured_from_texture(self):
        rule = {"kind": "palette", "key": "p", "swatches": [{"name": "leaf", "role": "main", "hex": "#28a03c"}], "delta_e_max": 10, "forbidden_hex": []}
        c = {"contract_id": "t", "version": 1, "rules": [rule]}
        self.assertTrue(C.run(c, glb(DOC), png(8, 8, GREEN), key=KEY)["ok"])
        red = png(8, 8, lambda x, y: (200, 20, 20, 255))
        self.assertEqual(statuses(C.run(c, glb(DOC), red, key=KEY))["palette:p"], "fail")
    def test_palette_without_texture_is_unmeasured_not_pass(self):
        rule = {"kind": "palette", "key": "p", "swatches": [{"name": "leaf", "role": "main", "hex": "#28a03c"}], "delta_e_max": 10}
        rec = C.run({"rules": [rule]}, glb(DOC), key=KEY)
        self.assertEqual(statuses(rec)["palette:p"], "unmeasured"); self.assertFalse(rec["ok"])
    def test_silhouette_iou_against_reference_mask(self):
        rule = {"kind": "silhouette", "key": "s", "iou_floor": 0.9}
        disc = lambda s: png(16, 16, lambda x, y: (0, 0, 0, 255) if (x - 8) ** 2 + (y - 8) ** 2 < s else (0, 0, 0, 0))
        c = {"rules": [rule]}
        self.assertEqual(statuses(C.run(c, glb(DOC), disc(30), disc(30), key=KEY))["silhouette:s"], "pass")
        self.assertEqual(statuses(C.run(c, glb(DOC), disc(8), disc(40), key=KEY))["silhouette:s"], "fail")
    def test_no_key_refuses_to_sign(self):
        with self.assertRaises(ValueError): C.run(CONTRACT, glb(DOC), key=b"short")
    def test_empty_contract_is_not_ok(self):
        self.assertFalse(C.run({"rules": []}, glb(DOC), key=KEY)["ok"])


class MeshoptSkinnedBodies(unittest.TestCase):
    """The sect bodies keep their inverse bind matrices in EXT_meshopt_compression buffers (bars-engine #1491 left them unmeasured)."""
    ROOT = __import__("os").path.join(__import__("os").path.dirname(__file__), "..", "..", "public", "foundry", "characters")

    def facts(self, name):
        raw = open(__import__("os").path.join(self.ROOT, name + ".glb"), "rb").read()
        return C.glb_facts(*C.read_glb_chunks(raw))

    def test_sect_bodies_read_in_metres(self):
        for name in ("sect-woman-b", "sect-man-a"):
            f = self.facts(name)
            self.assertIsNone(f["size_note"], name)
            # Measured, not assumed: both files are one metre tall (positions span +-1, skin scale 0.5, offset 0.5).
            self.assertAlmostEqual(f["size"]["height"], 1.0, delta=0.01, msg=name)

    def test_decoder_rejects_non_meshopt(self):
        with self.assertRaises(ValueError):
            C.meshopt_attributes(b"\x00" * 80, 4, 16)

    def test_undecodable_stays_unmeasured(self):
        doc = {"asset": {"version": "2.0"}, "nodes": [{"mesh": 0, "skin": 0}, {}], "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
               "accessors": [{"count": 3, "min": [0, 0, 0], "max": [1, 1, 1]}, {"count": 1, "type": "MAT4", "componentType": 5126, "bufferView": 0}],
               "bufferViews": [{"buffer": 1, "byteLength": 64, "extensions": {"EXT_meshopt_compression": {"buffer": 0, "byteOffset": 0, "byteLength": 8, "mode": "ATTRIBUTES", "byteStride": 64, "count": 1}}}],
               "skins": [{"joints": [1], "inverseBindMatrices": 1}]}
        f = C.glb_facts(doc, b"\xa0" + b"\x00" * 7)
        self.assertIsNone(f["size"])
        self.assertIsNotNone(f["size_note"])


if __name__ == "__main__":
    unittest.main()


class SizeTests(unittest.TestCase):
    """Size in metres (ticket: Box conformance: dequantize GLB size before metre bounds)."""

    def quantized(self, **node):
        # KHR_mesh_quantization: a normalized SHORT position spans -1..1 and the node's scale turns it into metres.
        doc = {"asset": {"version": "2.0"}, "scenes": [{"nodes": [0]}],
               "nodes": [dict({"mesh": 0}, **node)],
               "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
               "accessors": [{"componentType": 5122, "normalized": True, "count": 3, "type": "VEC3",
                              "min": [-16383, -32767, -8191], "max": [16383, 32767, 8191]}]}
        return doc

    def test_normalized_positions_are_dequantized_and_scaled_by_the_node(self):
        f = C.glb_facts(self.quantized(scale=[0.85, 0.85, 0.85]))
        self.assertAlmostEqual(f["size"]["height"], 1.7, places=3)
        self.assertAlmostEqual(f["size"]["width"], 0.85, places=2)
        self.assertIsNone(f["size_note"])

    def test_a_parent_scale_carries_down(self):
        doc = self.quantized()
        doc["scenes"] = [{"nodes": [1]}]
        doc["nodes"].append({"children": [0], "scale": [0.5, 0.5, 0.5]})
        self.assertAlmostEqual(C.glb_facts(doc)["size"]["height"], 1.0, places=3)

    def test_skinned_with_compressed_inverse_binds_is_unmeasured_not_raw_integers(self):
        doc = self.quantized(skin=0)
        doc["nodes"].append({"name": "Root"})
        doc["scenes"][0]["nodes"].append(1)
        doc["skins"] = [{"joints": [1], "inverseBindMatrices": 1}]
        doc["bufferViews"] = [{"buffer": 0, "byteLength": 64, "extensions": {"EXT_meshopt_compression": {}}}]
        doc["accessors"].append({"bufferView": 0, "componentType": 5126, "count": 1, "type": "MAT4"})
        f = C.glb_facts(doc, b"\0" * 64)
        self.assertIsNone(f["size"])
        self.assertIn("compressed", f["size_note"])
        rec = C.run({"contract_id": "c", "version": 1, "rules": [{"kind": "dimension", "key": "body", "units": "m",
                     "bounds": {"height": [1.4, 2.1]}}]}, glb(doc), key=KEY, now=5)
        self.assertEqual(rec["results"][0]["status"], "unmeasured")

    def test_skinned_with_plain_inverse_binds_reads_the_bind_pose(self):
        doc = self.quantized(skin=0)
        doc["nodes"].append({"name": "Root"})
        doc["scenes"][0]["nodes"].append(1)
        doc["skins"] = [{"joints": [1], "inverseBindMatrices": 1}]
        doc["bufferViews"] = [{"buffer": 0, "byteLength": 64}]
        doc["accessors"].append({"bufferView": 0, "componentType": 5126, "count": 1, "type": "MAT4"})
        s = 0.9  # the inverse bind carries the dequantization scale, as gltfpack writes it
        ibm = struct.pack("<16f", s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1)
        self.assertAlmostEqual(C.glb_facts(doc, ibm)["size"]["height"], 1.8, places=3)
