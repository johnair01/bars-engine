import { describe, expect, it } from 'vitest'
import { allowedHomesteadRequest } from '../account-bridge'

describe('Homestead account relay', () => {
  it('allows only the scoped receiver and an exact BAR read', () => {
    expect(allowedHomesteadRequest('GET', '/api/homestead')).toBe(true)
    expect(allowedHomesteadRequest('POST', '/api/homestead')).toBe(true)
    expect(allowedHomesteadRequest('GET', '/api/homestead?barId=c' + 'a'.repeat(24))).toBe(true)
    for (const path of ['/api/between/farm', '/api/homestead?playerId=other', '/api/homestead?barId=c' + 'a'.repeat(24) + '&playerId=other', '/api/homestead/../mcp', 'https://evil.test/api/homestead']) {
      expect(allowedHomesteadRequest('GET', path)).toBe(false)
    }
    expect(allowedHomesteadRequest('POST', '/api/homestead?barId=c' + 'a'.repeat(24))).toBe(false)
  })
})

import { homesteadRepairDestination } from '../account-bridge'
describe('homestead repair navigation', () => {
  const barId='c'+'b'.repeat(24), questId='c'+'q'.repeat(24), runId='c'+'r'.repeat(24), storyId='c'+'s'.repeat(24)
  const path='/adventures/'+storyId+'/play?'+new URLSearchParams({questId,runId,returnTo:'/board/homestead?barId='+barId})
  const b={action:'enter_repair',barId}
  const r={ok:true,mode:'entered',runId,path}
  it('allows only the server-approved repair entry and resume',()=>{
    expect(homesteadRepairDestination(b,r)).toBe(path)
    expect(homesteadRepairDestination({...b,action:'resume_repair'},{...r,mode:'resumed'})).toBe(path)
  })
  it('refuses changed source, wrong run, foreign route, duplicate query, and forged normal action',()=>{
    for(const bad of [{...r,path:'https://evil.test'+path},{...r,path:path+'&questId='+questId},{...r,path:path.replace(encodeURIComponent(barId), 'c'+'x'.repeat(24))},{...r,runId:'c'+'x'.repeat(24)},{...r,path:path.replace('/adventures/','/board/')},{...r,ok:false}])
      expect(homesteadRepairDestination(b,bad)).toBeNull()
    expect(homesteadRepairDestination({...b,action:'say'},r)).toBeNull()
    expect(homesteadRepairDestination({...b,action:'return_repair'},r)).toBeNull()
  })
})
