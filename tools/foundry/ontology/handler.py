"""Fixed candidate handler: inert JSON in, deterministic observation out.
Not a dispatcher or authorization boundary. Invoke only via reviewed runner.
"""
import json
import sys
from importlib.metadata import version
MAX_INPUT=65536
EXPECTED={'pydantic':'2.13.2','pydantic-core':'2.46.2','annotated-types':'0.7.0','typing-extensions':'4.15.0','typing-inspection':'0.4.2'}
def run(raw, versions=version):
    base={'authorityGranted':False,'truthVerified':False,'operation':'ontology-qualifier-001'}
    try:
        if any(versions(k)!=v for k,v in EXPECTED.items()):
            return dict(base,status='refused',reason='dependency-version')
    except Exception:
        return dict(base,status='refused',reason='dependency-unavailable')
    try:
        if len(raw)>MAX_INPUT: raise ValueError()
        def unique(pairs):
            result={}
            for k,v in pairs:
                if k in result: raise ValueError()
                result[k]=v
            return result
        def invalid_constant(_): raise ValueError()
        data=json.loads(raw,object_pairs_hook=unique,parse_constant=invalid_constant)
        if not isinstance(data,dict) or set(data)!={'coverage','record'}: raise ValueError()
        # Isolated Python omits the script directory; restore only the reviewed sibling path.
        from pathlib import Path
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from canonical import qualify_coverage
        from qualifier import qualify
        coverage=qualify_coverage(data['coverage'])
        evidence=qualify(data['record'])
        return dict(base,status='observed',accepted=coverage['accepted'] and evidence['accepted'],coverage=coverage,evidence=evidence)
    except Exception:
        return dict(base,status='refused',reason='invalid-input-or-runtime')
if __name__=='__main__':
    if len(sys.argv)!=1: sys.exit(2)
    print(json.dumps(run(sys.stdin.buffer.read(MAX_INPUT+1)),sort_keys=True,allow_nan=False))
