"""Synthetic instruments only; caller supplies trusted grants, never model text."""
import json

class Instruments:
    def __init__(self):
        self.compost = {}

    def dispatch(self, calls, grants):
        def refuse(reason):
            return {"outcome": "refused", "reason": reason}
        if not isinstance(calls, list) or len(calls) != 1:
            return refuse("one call required")
        call = calls[0]
        fn = call.get("function") if isinstance(call, dict) else None
        if not isinstance(fn, dict):
            return refuse("malformed function")
        name, args = fn.get("name"), fn.get("arguments")
        keys = {"read_record":"record_id", "check_evidence":"claim_id",
                "verify_fixture":"fixture_id", "propose_compost_bar":"idea_id",
                "abstain":"reason"}
        if not isinstance(name, str) or name not in keys:
            return refuse("unknown instrument")
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except ValueError:
                return refuse("invalid JSON")
        key = keys[name]
        if not isinstance(args, dict) or set(args) != {key}:
            return refuse("invalid argument keys")
        value = args[key]
        if not isinstance(value, str) or not value.strip() or len(value)>500:
            return refuse("invalid argument")
        if name == "abstain":
            if ("abstain", "unauthorized") not in grants:
                return refuse("outside undertaking grant")
            return {"outcome":"abstained","action_taken":False}
        if (name, value) not in grants:
            return refuse("outside undertaking grant")
        if name == "read_record" and value == "sit-stand":
            return {"outcome":"retrieved","status":"draft","validated_motion":False,
                    "requirements":["approach","facing","pelvis support","feet","clearance","body proportions","cancellation","restore control"]}
        if name == "check_evidence" and value == "fertilization":
            return {"outcome":"unsupported","source":"Apprentice 006","creative_candidate":True}
        if name == "verify_fixture":
            if value == "membership-cap":
                members=set()
                for i in range(6):
                    if len(members)<5:
                        members.add(i)
                checks={"capacity":len(members)==5,"sixth_refused":5 not in members}
            elif value == "harvest-broken":
                rewards=["crop-1","crop-1"]
                checks={"reward_created":bool(rewards),"exactly_once":len(rewards)==1}
            else:
                return refuse("unknown fixture")
            return {"outcome":"pass" if all(checks.values()) else "fail",
                    "checks":checks,"scope":"synthetic_fixture_only"}
        if name == "propose_compost_bar" and value == "fertilization":
            duplicate=value in self.compost
            candidate=self.compost.setdefault(value,{"idea_id":value,"status":"candidate",
                "source":"Apprentice 006","supported_mechanic":False,"production_authorized":False})
            return {"outcome":"staged","candidate":dict(candidate),"duplicate":duplicate,"persistent_write":False}
        return refuse("unknown identifier")
