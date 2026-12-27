"""Council Instance/Campaign administration contracts.

The TypeScript MCP boundary validates the same small read inputs and the admin
Instance form uses the same domain values. Historical Instance rows may contain
other domain strings; this contract governs new writes, not legacy readback.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing import Annotated


InstanceDomainType = Literal["party", "fundraiser", "hackathon", "business", "house", "world"]
NonEmptyId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]


class InstanceAdminListInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    limit: int = Field(default=50, ge=1, le=50)


class InstanceAdminReadInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: NonEmptyId


class InstanceIdentityInput(BaseModel):
    """Minimal identity for a future authorized create/update operation."""

    model_config = ConfigDict(extra="forbid", strict=True)
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=128)
    name: str = Field(min_length=1, max_length=200)
    domainType: InstanceDomainType
    isEventMode: bool = False


class CampaignDraftInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    instanceId: NonEmptyId
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=128)
    description: str = Field(default="", max_length=4000)
    parentCampaignId: NonEmptyId | None = None


class ClassifyWorldInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: NonEmptyId
    expectedUpdatedAt: str = Field(min_length=1, max_length=64)
