import resolveAnswer from './response.cjs'
import { DurableObject } from 'cloudflare:workers'

export class JudgeLimit extends DurableObject {
  busy = 0
  async fetch(request) {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
    const hour = Math.floor(Date.now()/3600000)
    const kv = this.ctx.storage.kv
    const state = kv.get('limits')
    const usage = state?.hour === hour ? state : {hour,total:0,ips:new Map()}
    const count = usage.ips.get(ip) || 0
    if(this.busy >= 2 || usage.total >= 30 || count >= 6)
      return reply(429,'当前请求较多或已达试用上限，请稍后重试。')
    usage.total++
    usage.ips.set(ip,count+1)
    kv.put('limits',usage)
    this.busy++
    try {
      return await judge(await request.text(),this.env.AGENTARTS_URL,this.env.AGENTARTS_KEY)
    } finally { this.busy-- }
  }
}

const headers = {
  'Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
}
const reply = (status,text) => new Response(text,{status,headers})
export default {
  async fetch(request,env) {
    const url = new URL(request.url)
    if(url.pathname==='/health') return reply(200,'ok')
    if(url.pathname!=='/judge'){
      const file=await env.ASSETS.fetch(request)
      const response=new Response(file.body,file)
      for(const [name,value] of Object.entries(headers)) response.headers.set(name,value)
      return response
    }
    if(request.method!=='POST')return reply(404,'')
    if(request.headers.get('Origin')!==url.origin || request.headers.get('Content-Type')!=='application/json')
      return reply(403,'请从本站提交。')
    if(!env.AGENTARTS_KEY || !env.AGENTARTS_URL)return reply(503,'服务尚未配置。')
    let query
    try {
      let body=''
      for await(const chunk of request.body.pipeThrough(new TextDecoderStream())){
        body+=chunk
        if(body.length>6000)return reply(413,'请缩短申请。')
      }
      query=JSON.parse(body).query
      if(typeof query!=='string'||!query.trim()||query.length>5000)throw Error()
    } catch { return reply(400,'请检查申请。') }
    try {
      const stub=env.LIMITER.get(env.LIMITER.idFromName('global'))
      return await stub.fetch(request.url,{method:'POST',body:query,headers:{
        'CF-Connecting-IP':request.headers.get('CF-Connecting-IP') || 'unknown'
      }})
    } catch { return reply(503,'服务暂时不可用。') }
  }
}
function payload(query){return {query,inputs:{query,user_input:query},user_input:query}}
function parse(raw){
 let parts=[]
 for(const line of raw.split(/\r?\n/)){
 if(!line.startsWith('data:'))continue
 try{parts.push(JSON.parse(line.slice(5)))}catch{}
 }
 if(!parts.length)try{parts=[JSON.parse(raw)]}catch{}
 const items=parts.map(x=>x.data??x)
 const verdict=items.map(x=>x.outputs?.verdict_document??x.verdict_document??x.output?.verdict_document).filter(Boolean).at(-1)
 return verdict||items.map(x=>x.choices?.[0]?.delta?.content??x.answer??x.response??x.output?.text??x.content??x.text??x.outputs?.answer).filter(x=>typeof x==='string').join('')||'未识别判决书格式，请检查工作流结束节点和响应。'
}

async function judge(query,url,key){
 try{
 const u=new URL(url)
 if(u.protocol!=='https:'||!u.hostname.endsWith('.huaweicloud-agentarts.com')||!/^\/runtimes\/[\w-]+\/invocations$/.test(u.pathname))throw Error()
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(u.href))
 if(Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('').toUpperCase()!=='B46059A53942C15990397DB5A3F4969B263E50A3FFC2DE20BAECBDE713B0E003')return reply(503,'服务地址错误。')
 // Never follow redirects or forward credentials to another destination.
 const options={method:'POST',redirect:'manual',signal:AbortSignal.timeout(240000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','x-hw-agentarts-session-id':crypto.randomUUID()},body:JSON.stringify(payload(query))}
 let r=await fetch(u.href,options)
 // Only replay when the gateway reports that it could not resolve the origin.
 if(r.status===530){
   const detail=await r.text()
   if(/error(?: code)?[:\s]+(?:1016|1001)\b|origin dns error|dns resolution error/i.test(detail)){
     await new Promise(resolve=>setTimeout(resolve,1500))
     r=await fetch(u.href,options)
   }
   if(r.status===530)return reply(503,'暂时无法连接判决服务（530）。填写内容仍在本页，请稍后重新提交。')
 }
 if(r.status>=300 && r.status<400)return reply(502,'已拒绝上游跳转。')
 if(!r.ok)return reply(502,'华为云调用失败 HTTP '+r.status)
  const raw=await r.text()
 let records=raw.split(/\r?\n/).map(l=>{try{return JSON.parse(l.replace(/^data:\s*/,''))}catch{}}).filter(Boolean)
 try{records=[JSON.parse(raw)]}catch{}

 const answer=resolveAnswer(records,parse(raw))
 if(typeof answer!=='string'||!answer.includes('首席判官'))return reply(502,'判决生成未完成，请稍后重试。')
 const start=answer.search(/^\s*(?:⚖️?\s*)?裁决[：:]/m)
 if(start<0)return reply(502,'判决格式异常，请重试。')
 return reply(200,answer.slice(start))
 }catch{return reply(502,'云端暂时不可用，请稍后再试。')}
}


