from typing import Literal
from pydantic import BaseModel, ConfigDict, StringConstraints, ValidationError
from typing import Annotated
import json
Nonblank=Annotated[str,StringConstraints(strip_whitespace=True,min_length=1)]
class Strict(BaseModel):
    model_config=ConfigDict(strict=True,extra='forbid')
class Claim(Strict):
    id:Nonblank
    state:Literal['verified','hypothesis']
    evidence:list[Nonblank]
class Evidence(Strict):
    id:Nonblank
    source:Nonblank
class Record(Strict):
    id:Nonblank
    kind:Literal['research']
    provenance:Nonblank
    claims:list[Claim]
    evidence:list[Evidence]
    inherits:list[Nonblank]
def semantic(record, known):
    errors=[]
    ids=[e['id'] for e in record['evidence']]
    claims=[c['id'] for c in record['claims']]
    if len(set(ids))!=len(ids) or len(set(claims))!=len(claims): errors.append('duplicate-id')
    for c in record['claims']:
        if c['state']=='verified' and not c['evidence']: errors.append('missing-evidence')
        if set(c['evidence'])-set(ids): errors.append('dangling-evidence')
    if set(record['inherits'])-set(known): errors.append('unresolved-inheritance')
    return sorted(set(errors))
def qualify(raw,known=()):
    try: record=Record.model_validate(raw).model_dump()
    except ValidationError as e:
        return {'accepted':False,'errors':sorted([{'loc':list(x['loc']),'type':x['type']} for x in e.errors()],key=lambda x:json.dumps(x,sort_keys=True)),'authorityGranted':False}
    errors=semantic(record,known)
    return {'accepted':not errors,'errors':errors,'authorityGranted':False,'truthVerified':False}
