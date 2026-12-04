import 'server-only'
import type { ReviewedStoredAssociation } from './foundry-stored-registration'

// Reviewed migration inventory from Council receipt 2026-12-04-env-bible-v1_1-reference-index-receipt.
// Scoped look approval is preserved in the authority note, not promoted to globally approved.
const inventory = [
  {
    "id": "1A",
    "artifactPath": "source/lib/art/1A.png",
    "expectedOriginalSha": "462d724f7dc9f6ebf64bd501e3494de27dbf0b67c3b07ccd2ca6cfa4b8e2f6ef",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1A",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1B.1",
    "artifactPath": "source/lib/art/1B.1.png",
    "expectedOriginalSha": "ceb7ae81c612d2449ef28dbe7e58be0a133c2e7591d850af47cea95c1e697d65",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1B.1",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1B.2",
    "artifactPath": "source/lib/art/1B.2.png",
    "expectedOriginalSha": "65f987782483869c6cf35289675d8a9a116171f8a863666dbe5d3d3388065b2b",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1B.2",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1B.3",
    "artifactPath": "source/lib/art/1B.3.png",
    "expectedOriginalSha": "97655e7303aeb892beffe0e7d5f20f593483bccff140647eba5f4cdebf871217",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1B.3",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1B.4",
    "artifactPath": "source/lib/art/1B.4.png",
    "expectedOriginalSha": "280036410bbdda2fdfe6ac19d3eeba38fe0ef9ca73ea7ce00be1581179a90a32",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1B.4",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1B.5",
    "artifactPath": "source/lib/art/1B.5.png",
    "expectedOriginalSha": "f3ca4df8b987b5066d0733022da29216b6694933e773dcabcd2dfaaa1536ec55",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1B.5",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1B.6",
    "artifactPath": "source/lib/art/1B.6.png",
    "expectedOriginalSha": "1ae0d5be4b09f935472e4471782e343da835ec75e649fc043f1a59da4fe9fdf5",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1B.6",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1C.1",
    "artifactPath": "source/lib/art/1C.1.png",
    "expectedOriginalSha": "e2d783bfe39610c272cbc77e2a2fe833d29e6e5f3cf4a04ec32404f1732b72af",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1C.1",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1C.2",
    "artifactPath": "source/lib/art/1C.2.png",
    "expectedOriginalSha": "dfe6bbc6692d91627b814f800f6b1ffe56ea0c10406cc157615bdb7cb8934523",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1C.2",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1C.3",
    "artifactPath": "source/lib/art/1C.3.png",
    "expectedOriginalSha": "dcb96e18ef6337ceac4e3c77143fcedab13dd59dad67bb1d37f10b4eb8dff99a",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1C.3",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1C.4",
    "artifactPath": "source/lib/art/1C.4.png",
    "expectedOriginalSha": "6f1ecc25a268aaa1933690afafbc233fb44070bfa1ae0b32ff7e4c18b7708c57",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1C.4",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1D.1",
    "artifactPath": "source/lib/art/1D.1.png",
    "expectedOriginalSha": "d72960fa3602ece58d30d4af77213daac4d7a0846a19905efa869f5ed3b29564",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1D.1",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1D.2",
    "artifactPath": "source/lib/art/1D.2.png",
    "expectedOriginalSha": "5e5930070386020221fd29e35385465f8684d25e3199fe18eed13c2bd25d417f",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1D.2",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1D.3",
    "artifactPath": "source/lib/art/1D.3.png",
    "expectedOriginalSha": "b4cebe2bf99cbcc19fbc7c393a678494078a54cd1e82c52a4081d2adfea7e77d",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1D.3",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1D.4",
    "artifactPath": "source/lib/art/1D.4.png",
    "expectedOriginalSha": "9bc25ab17502e39e9c484f61bdde5afbac79559d7de354c1adf84621c9c89e17",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1D.4",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1D.5",
    "artifactPath": "source/lib/art/1D.5.png",
    "expectedOriginalSha": "52bc916da0198018d5de0f1c3806f35c776edabbd075c916b13578da0e5b5099",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1D.5",
    "classification": "Direction (vocabulary and material)",
    "approval": "unapproved",
    "approvalScope": "unapproved; printed sizes do not bind a map",
    "decisions": ""
  },
  {
    "id": "1E.1",
    "artifactPath": "source/lib/art/1E.1.png",
    "expectedOriginalSha": "078cb84e219b3afe723b84d6019deb4271088581070bd99f218ff59b2a986b1e",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.1",
    "classification": "Inspiration",
    "approval": "unapproved",
    "approvalScope": "unapproved; atmosphere only",
    "decisions": ""
  },
  {
    "id": "1E.1A",
    "artifactPath": "source/lib/art/1E.1A.png",
    "expectedOriginalSha": "a41c038430b81c371bcfd02eaea2f8741601dcb55f462349b551db9045030a63",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.1A",
    "classification": "Finished target for Bare Mountain look",
    "approval": "candidate",
    "approvalScope": "candidate; not Council-approved",
    "decisions": ""
  },
  {
    "id": "1E.1B",
    "artifactPath": "source/lib/art/1E.1B.png",
    "expectedOriginalSha": "d69a51707454d75c49121cdfc307dd94ef066513e29afbb95f44f93ab4d57d21",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.1B",
    "classification": "Inspiration",
    "approval": "unapproved",
    "approvalScope": "unapproved; atmosphere only",
    "decisions": ""
  },
  {
    "id": "1E.1C",
    "artifactPath": "source/lib/art/1E.1C.png",
    "expectedOriginalSha": "a1cd778df0e8b077330e01286e732debae5a09d260866ade2b7387396279f489",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.1C",
    "classification": "Finished target for Bare Mountain look",
    "approval": "candidate",
    "approvalScope": "candidate; not Council-approved",
    "decisions": ""
  },
  {
    "id": "1E.1D",
    "artifactPath": "source/lib/art/1E.1D.png",
    "expectedOriginalSha": "7f06586dd6470e9d4c0da368dcbd8bb2733629539ac6664f95844abf5be56e82",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.1D",
    "classification": "Finished target for the Intimate Sect look",
    "approval": "unapproved",
    "approvalScope": "approved for that look only (his A on efx-sect-reference-q-1)",
    "decisions": "efx-sect-reference-q-1"
  },
  {
    "id": "1E.1E",
    "artifactPath": "source/lib/art/1E.1E.png",
    "expectedOriginalSha": "813fa7a7e5f98b3cbd57f81a1cafcdd46f567d3d79dd45ea203e7fd03feb9221",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.1E",
    "classification": "Finished target for Bare Mountain look",
    "approval": "candidate",
    "approvalScope": "candidate; not Council-approved; the geography stays rejected as playable",
    "decisions": ""
  },
  {
    "id": "1E.2A",
    "artifactPath": "source/lib/art/1E.2A.png",
    "expectedOriginalSha": "25d6de614ec19be85733d293ca416e742a9d4c77bd49a9cbd08bb744d105a77b",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.2A",
    "classification": "Study",
    "approval": "unapproved",
    "approvalScope": "unapproved; not matched views of any map",
    "decisions": ""
  },
  {
    "id": "1E.2B",
    "artifactPath": "source/lib/art/1E.2B.png",
    "expectedOriginalSha": "e249fc6d0d128cdc8486434315d07e592348bdf7ceb4d129e452d04dce74ae13",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.2B",
    "classification": "Finished target for blockout read",
    "approval": "candidate",
    "approvalScope": "candidate; printed validation claims unsupported",
    "decisions": ""
  },
  {
    "id": "1E.2C",
    "artifactPath": "source/lib/art/1E.2C.png",
    "expectedOriginalSha": "342cdc8dc201abbc233445d9645b23294a931a448e7442e145f0b23aaea859b1",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.2C",
    "classification": "Study",
    "approval": "unapproved",
    "approvalScope": "unapproved; not matched views of any map",
    "decisions": ""
  },
  {
    "id": "1E.3",
    "artifactPath": "source/lib/art/1E.3.png",
    "expectedOriginalSha": "44b5590a8cf9fbed7555ccfe97e022a75e0488b70f0a88d25fe496eacebe43ab",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet 1E.3",
    "classification": "Superseded by Map 1.4.0",
    "approval": "unapproved",
    "approvalScope": "superseded; first proposal only",
    "decisions": ""
  },
  {
    "id": "C01",
    "artifactPath": "source/lib/art/C01.png",
    "expectedOriginalSha": "49a9bbea6be932ed17e5e6db5a52c74cd21d677d084fa4a0dff3e11c3fab04d9",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet C01",
    "classification": "Contract illustration",
    "approval": "unapproved",
    "approvalScope": "reference; the Map Before Scene text governs",
    "decisions": ""
  },
  {
    "id": "R01",
    "artifactPath": "source/lib/art/R01.png",
    "expectedOriginalSha": "f65f82fab29167628d4d69a4ea5374a87f3a94cad31823e4ec70571618c9673c",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet R01",
    "classification": "Rejected",
    "approval": "unapproved",
    "approvalScope": "rejected; never a faction kit",
    "decisions": ""
  },
  {
    "id": "R02",
    "artifactPath": "source/lib/art/R02.png",
    "expectedOriginalSha": "f0eab5b7d8cf1ca86d30165d4ccb40e6672a3bfa692bf192f54c3d4b64a607fc",
    "researchId": "2026-12-01-env-foundry-exp001-bible-v1_1-r2",
    "title": "Environment Bible sheet R02",
    "classification": "Superseded",
    "approval": "unapproved",
    "approvalScope": "superseded by the four 1C pages",
    "decisions": ""
  },
  {
    "id": "09a",
    "artifactPath": "source/v1_1-update/references/09a.png",
    "expectedOriginalSha": "ebf3cabe0c1b1adc50c18541f10d958e46381e276416e26f2234067dcfa7ab55",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 09a",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "09b",
    "artifactPath": "source/v1_1-update/references/09b.png",
    "expectedOriginalSha": "6607c895638e9b6733fde48ed44dad1768756100a12c45a466647c6b7f8502a5",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 09b",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "09c",
    "artifactPath": "source/v1_1-update/references/09c.png",
    "expectedOriginalSha": "e7344b3403d9e2e78cce71817fa18062908a40b74d55e235877c723b0dcaf116",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 09c",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "10a",
    "artifactPath": "source/v1_1-update/references/10a.png",
    "expectedOriginalSha": "3727e410224f4c74490c0aa2fb25f50a15f19b2b8a7d966e2cbaca6d161d9d80",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 10a",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "10b",
    "artifactPath": "source/v1_1-update/references/10b.png",
    "expectedOriginalSha": "00aa7e372627478275d5c045c50f4268a2d56a586509ce5f5aad3253458752d8",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 10b",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "10c",
    "artifactPath": "source/v1_1-update/references/10c.png",
    "expectedOriginalSha": "7e8b075f5e33e215ce9147cfa1af928107198019cf10ddb7e732db22bbbc2999",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 10c",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "10d",
    "artifactPath": "source/v1_1-update/references/10d.png",
    "expectedOriginalSha": "3e95064a51f187e37d86afca29096ba0e831ddc3b9101a057e2838b5d2233306",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 10d",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "10e-01",
    "artifactPath": "source/v1_1-update/references/10e-01.png",
    "expectedOriginalSha": "ad7c11cd511f1ed2dd469c594d3ae2f7e4ca39652e1588bc34d0c5122d358410",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 10e-01",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "10e-02",
    "artifactPath": "source/v1_1-update/references/10e-02.png",
    "expectedOriginalSha": "2831921ff3ad89e4baf94c31df5905b4bcb48fdd30ce12dbfa892c037533a814",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 10e-02",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "10e-03",
    "artifactPath": "source/v1_1-update/references/10e-03.png",
    "expectedOriginalSha": "2d5c12fd24851be3c8cffddf142e08c08d0cc2fffbb517ff6ff0ff40320466f0",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet 10e-03",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  },
  {
    "id": "T02",
    "artifactPath": "source/v1_1-update/references/T02.jpeg",
    "expectedOriginalSha": "c0fb74e9044cd9ffa3514b9cb5313f09715489badcbfdc742bf912461df5b54d",
    "researchId": "design-source-calrunian-character-art-bible-v1-1",
    "title": "Character Bible sheet T02",
    "classification": "character-source-material",
    "approval": "unapproved",
    "approvalScope": "Character source material; provisional Bible direction, no individual approval inferred",
    "decisions": ""
  }
] as const
export const BIBLE_BACKFILL_IDS = inventory.map(row => row.id)
export function reviewedBibleAssociation(id: string): ReviewedStoredAssociation {
  const row = inventory.find(item => item.id === id)
  if (!row) throw new Error('Unknown reviewed Bible sheet.')
  return {...row, manifestPath:'env-foundry-exp001/manifest.json',manifestSha:'bfdb21483a87fe969a8edde1f53c329f01dd16b7977d83bfb5786324dee11ccd'}
}
