import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
registerHooks({resolve(s,c,next){return s==='cloudflare:workers'?{shortCircuit:true,url:'data:text/javascript,export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env}}'}:next(s,c)}})
import {createHash} from 'node:crypto'
const testURL='https://fake.huaweicloud-agentarts.com/runtimes/demo/invocations'
registerHooks({load(url,ctx,next){const mod=next(url,ctx);if(!url.endsWith('/worker.mjs'))return mod;return {...mod,source:mod.source.toString().replace(/[A-F0-9]{64}/,createHash('sha256').update(testURL).digest('hex').toUpperCase())}}})
const {default:worker,JudgeLimit}=await import('./worker.mjs')
const origin='https://test.workers.dev'
const env={AGENTARTS_KEY:'mock-key',AGENTARTS_URL:'https://fake.huaweicloud-agentarts.com/runtimes/demo/invocations'}
const data=new Map()
const limiter=new JudgeLimit({storage:{kv:{get:k=>structuredClone(data.get(k)),put:(k,v)=>data.set(k,structuredClone(v))}}},env)
env.LIMITER={idFromName:n=>n,get:()=>({fetch:(url,init)=>limiter.fetch(new Request(url,init))})}
const verdict='裁决：通过\n首席判官：建议购买\n行动建议：购买'
let calls=[],status=200,raw=JSON.stringify({outputs:{responseContent:verdict}})
globalThis.fetch=async (input,init)=>{
 const req=new Request(input,init)
 calls.push(req)
 return new Response(raw,{status})
}
async function verify(code,body='{"query":"测试购买"}',headers={},config=env){
 const res=await worker.fetch(new Request(origin+'/judge',{method:'POST',headers:{origin,'content-type':'application/json','cf-connecting-ip':'192.0.2.1',...headers},body}),config,{})
 const answer=await res.text()
 assert.equal(res.status,code,answer)
 assert.ok(!answer.includes('mock-key'))
 if(code===200)assert.equal(answer.trim(),verdict)
}
await verify(403,undefined,{origin:'https://wrong.example'})
await verify(503,undefined,{}, {})
await verify(400,'{')
await verify(400,'{"query":" "}')
await verify(413,'a'.repeat(6100))
assert.equal(calls.length,0)
await verify(200)
assert.equal(calls[0].redirect,'manual')
assert.equal(calls[0].headers.get('Authorization'),'Bearer mock-key')
assert.equal((await calls[0].json()).query,'测试购买')
raw=['草稿',verdict].map(responseContent=>'data: '+JSON.stringify({outputs:{responseContent}})).join('\n')
await verify(200)
raw='invalid'
await verify(502)
status=401
await verify(502)
status=200
raw=JSON.stringify({outputs:{verdict_document:verdict}})
await verify(200)
await verify(200)
await verify(429)
assert.equal(calls.length,6)
data.clear()
const mockFetch=globalThis.fetch
globalThis.fetch=async (...args)=>{
 const response=await mockFetch(...args)
 status=200
 raw=JSON.stringify({outputs:{verdict_document:verdict}})
 return response
}
status=530
raw='error code: 1016'
await verify(200)
assert.equal(calls.length,8)
assert.equal(calls[6].headers.get('x-hw-agentarts-session-id'),calls[7].headers.get('x-hw-agentarts-session-id'))
globalThis.fetch=mockFetch
status=530
raw='unknown'
await verify(503)
assert.equal(calls.length,9)
raw='Origin DNS error'
await verify(503)
assert.equal(calls.length,11)
console.log('15 cases OK')



