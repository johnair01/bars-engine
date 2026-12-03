import inspect
from instruments import slab, disc, ramp, blocker, stair, compose

TOOLS = {f.__name__: f for f in (slab,disc,ramp,blocker,stair)}

class Candidate:
    def __init__(self, allowed, fixed=()):
        self.allowed=frozenset(allowed)
        if not self.allowed <= TOOLS.keys(): raise ValueError("unknown grant")
        self.solids=compose(fixed)
        self.calls=0

    def invoke(self,name,args):
        if self.calls>=40: raise ValueError("call budget")
        self.calls+=1
        if name not in self.allowed or type(args) is not dict: raise ValueError("denied")
        f=TOOLS[name]
        try: inspect.signature(f).bind(**args)
        except TypeError as e: raise ValueError("invalid arguments") from e
        result=f(**args)
        group=result["solids"] if name=="stair" else [result]
        self.solids=compose(self.solids,group)
        return {"added":[s["id"] for s in group],"count":len(self.solids)}

    def snapshot(self):
        return compose(self.solids)
