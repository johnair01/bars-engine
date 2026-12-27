import { describe, expect, it, vi, beforeEach } from 'vitest'
vi.mock('server-only',()=>({}))
const mocks=vi.hoisted(()=>({resolve:vi.fn(),list:vi.fn(),verify:vi.fn(),publish:vi.fn()}))
vi.mock('../foundry-stored-reference',()=>({resolveStoredReference:mocks.resolve}))
vi.mock('../store',()=>({listResearchReferences:mocks.list}))
vi.mock('../foundry-images',()=>({verifiedReference:mocks.verify,publishFoundryEvidence:mocks.publish}))
import {registerReviewedStoredReference,type ReviewedStoredAssociation} from '../foundry-stored-registration'
const bytes=Buffer.from('fixture')
const sha='a'.repeat(64)
const association:ReviewedStoredAssociation={manifestPath:'fixture/manifest.json',manifestSha:'b'.repeat(64),artifactPath:'art/a.png',expectedOriginalSha:sha,researchId:'research-a',title:'Fixture',classification:'environment',approval:'unapproved',approvalScope:'candidate only',decisions:''}
beforeEach(()=>{vi.resetAllMocks();mocks.resolve.mockResolvedValue({bytes,sha256:sha,size:bytes.length,manifestSha:association.manifestSha,artifactPath:association.artifactPath});mocks.list.mockResolvedValue([]);mocks.verify.mockResolvedValue(true);mocks.publish.mockResolvedValue({id:'receipt'})})
describe('reviewed stored registration',()=>{
 it('defaults to read-only resolution',async()=>{expect(await registerReviewedStoredReference(association)).toMatchObject({status:'resolved',sha256:sha});expect(mocks.publish).not.toHaveBeenCalled()})
 it('publishes exact resolved bytes with reviewed scope',async()=>{expect(await registerReviewedStoredReference(association,false)).toMatchObject({status:'registered'});expect(mocks.publish).toHaveBeenCalledWith(bytes,expect.objectContaining({researchId:'research-a',approval:'unapproved',expectedOriginalSha:sha,source:expect.stringContaining('candidate only')}))})
 it('does not duplicate a verified association',async()=>{mocks.list.mockResolvedValue([{id:'existing',data:{original:{sha}}}]);expect(await registerReviewedStoredReference(association,false)).toMatchObject({status:'existing',referenceIds:['existing']});expect(mocks.publish).not.toHaveBeenCalled()})
 it('refuses a broken existing association',async()=>{mocks.list.mockResolvedValue([{id:'existing',data:{original:{sha}}}]);mocks.verify.mockResolvedValue(null);await expect(registerReviewedStoredReference(association,false)).rejects.toThrow('missing original bytes');expect(mocks.publish).not.toHaveBeenCalled()})
 it('does not publish if source resolution fails',async()=>{mocks.resolve.mockRejectedValue(new Error('integrity'));await expect(registerReviewedStoredReference(association,false)).rejects.toThrow('integrity');expect(mocks.publish).not.toHaveBeenCalled()})
 it('requires a decision for approved status',async()=>{await expect(registerReviewedStoredReference({...association,approval:'approved'},false)).rejects.toThrow('authority');expect(mocks.publish).not.toHaveBeenCalled()})
 it('paginates existing associations',async()=>{mocks.list.mockResolvedValueOnce(Array.from({length:50},(_,i)=>({id:String(i),data:{}}))).mockResolvedValueOnce([{id:'later',data:{original:{sha}}}]);expect(await registerReviewedStoredReference(association,false)).toMatchObject({status:'existing',referenceIds:['later']});expect(mocks.list).toHaveBeenNthCalledWith(2,'research-a',50,50)})
})
