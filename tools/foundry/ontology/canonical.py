from pydantic import BaseModel, ConfigDict, JsonValue, ValidationError, create_model
import json
OWNERS = dict(design_intent='diplomat', intrinsic_pleasure='shaman', ontology_objects='sage', mechanical_claims='architect', aqal_attention='shaman', agency_and_consent='diplomat', evidence_and_unknowns='sage', provenance_effects='regent', risks_and_tests='challenger', implementation_translation='architect', decision_or_open_authority='regent')
Canonical = create_model('CanonicalCoverage', __config__=ConfigDict(strict=True, extra='forbid', allow_inf_nan=False), **{k:(JsonValue, ...) for k in OWNERS})
def qualify_coverage(raw):
    result = {'authorityGranted':False,'truthVerified':False,'scope':'field-coverage-only','owners':dict(OWNERS)}
    try:
        data=Canonical.model_validate(raw).model_dump()
        errors=[{'loc':[k],'type':'empty-field'} for k,v in data.items() if v is None or isinstance(v,str) and not v.strip() or isinstance(v,(list,dict)) and not v]
        json.dumps(data,allow_nan=False)
    except ValidationError as e:
        errors=[{'loc':list(x['loc']),'type':x['type']} for x in e.errors()]
    except ValueError:
        errors=[{'loc':[],'type':'nonfinite-json'}]
    return dict(result,accepted=not errors,errors=sorted(errors,key=lambda x:json.dumps(x,sort_keys=True)))
