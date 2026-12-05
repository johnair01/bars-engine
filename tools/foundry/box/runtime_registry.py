"""Trusted broker configuration; never populated from job arguments."""
import re
from dataclasses import dataclass

PYTHON_IMAGE = "docker.io/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016"

@dataclass(frozen=True)
class Runtime:
    image: str
    entrypoint: str
    memory_mib: int

def registry(node_image=None):
    result = {"python3": Runtime(PYTHON_IMAGE, "/usr/local/bin/python3", 512)}
    if node_image is not None:
        if not isinstance(node_image, str) or not re.fullmatch(r"docker\.io/library/node@sha256:[0-9a-f]{64}", node_image):
            raise ValueError("approved digest-pinned Node image required")
        result["node"] = Runtime(node_image, "/usr/local/bin/node", 5120)
    return result

def select(runtime, runtimes):
    if runtime not in runtimes:
        raise ValueError("runtime not approved")
    return runtimes[runtime]

def recovery_image(record):
    # Legacy records predate runtime selection and were Python-only.
    if "runtime" not in record and "image" not in record:
        return PYTHON_IMAGE
    runtime, image = record.get("runtime"), record.get("image")
    if runtime == "python3" and image == PYTHON_IMAGE:
        return image
    if runtime == "node" and isinstance(image, str) and re.fullmatch(r"docker\.io/library/node@sha256:[0-9a-f]{64}", image):
        return image
    raise ValueError("invalid journal runtime provenance")
