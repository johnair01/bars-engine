from pydantic import ValidationError

from .instance_campaign import CampaignDraftInput, InstanceAdminListInput, InstanceAdminReadInput, InstanceIdentityInput


def test_world_identity_and_strict_admin_inputs():
    identity = InstanceIdentityInput.model_validate({"slug": "calrunia", "name": "Calrunia", "domainType": "world"})
    assert identity.domainType == "world"
    assert identity.isEventMode is False
    assert InstanceAdminReadInput.model_validate({"id": "calrunia"}).id == "calrunia"
    assert InstanceAdminListInput.model_validate({}).limit == 50
    assert CampaignDraftInput.model_validate({"instanceId": "calrunia", "name": "Seedcraft", "slug": "seedcraft-campaign-001"}).parentCampaignId is None

    for bad in (
        {"slug": "Calrunia", "name": "Calrunia", "domainType": "world"},
        {"slug": "calrunia", "name": "Calrunia", "domainType": "unknown"},
        {"slug": "calrunia", "name": "Calrunia", "domainType": "world", "isEventMode": "false"},
    ):
        try:
            InstanceIdentityInput.model_validate(bad)
            assert False, f"Accepted invalid identity: {bad}"
        except ValidationError:
            pass

    for model, bad in ((InstanceAdminReadInput, {"id": ""}), (InstanceAdminListInput, {"limit": 51}),
                       (InstanceAdminListInput, {"limit": 1, "extra": True}),
                       (CampaignDraftInput, {"instanceId": "calrunia", "name": "Seedcraft", "slug": "Bad Slug"})):
        try:
            model.model_validate(bad)
            assert False, f"Accepted invalid admin input: {bad}"
        except ValidationError:
            pass
