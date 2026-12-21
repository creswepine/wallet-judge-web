const http=require('node:http'),fs=require('node:fs')
const url=process.env.AGENTARTS_URL
let key=process.env.AGENTARTS_KEY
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

const port=Number(process.env.PORT||3000)
const counts=new Map()
let busy=0,total=0
setInterval(()=>{counts.clear();total=0},3600000).unref()
http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
 res.setHeader('Content-Type','text/plain;charset=utf-8')
 if(req.url==='/'&&req.method==='GET')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(fs.readFileSync(__dirname+'/index.html'))
 if(req.url==='/health')return res.end('ok')
 if(req.url!=='/judge'||req.method!=='POST')return res.writeHead(404).end()
 if(req.headers.origin!=='https://'+req.headers.host||req.headers['content-type']!=='application/json')return res.writeHead(403).end('请从本站提交。')
 if(!key||!url)return res.writeHead(503).end('服务尚未配置。')
 const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').at(-1).trim()
 let body=''
 req.setEncoding('utf8')
 try{
 for await(const s of req){body+=s;if(body.length>6000)return res.writeHead(413).end('请缩短申请。')}
 const {query}=JSON.parse(body)
 if(typeof query!=='string'||!query.trim()||query.length>5000)throw Error()
 const u=new URL(url)
 if(u.protocol!=='https:'||!u.hostname.endsWith('.huaweicloud-agentarts.com')||!/^\/runtimes\/[\w-]+\/invocations$/.test(u.pathname))throw Error()
 if(busy>=2||total>=30||(counts.get(ip)||0)>=6)return res.writeHead(429).end('当前请求较多或已达试用上限，请稍后重试。')
 busy++;total++;counts.set(ip,(counts.get(ip)||0)+1)
 try{
 const r=await fetch(u,{method:'POST',redirect:'error',signal:AbortSignal.timeout(240000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','x-hw-agentarts-session-id':crypto.randomUUID()},body:JSON.stringify(payload(query))})
 if(!r.ok)return res.writeHead(502).end('华为云调用失败 HTTP '+r.status)
  const raw=await r.text()
 let records=raw.split(/\r?\n/).map(l=>{try{return JSON.parse(l.replace(/^data:\s*/,''))}catch{}}).filter(Boolean)
 try{records=[JSON.parse(raw)]}catch{}

 const answer=require('./response.cjs')(records,parse(raw))
 if(typeof answer!=='string'||!answer.includes('首席判官'))return res.writeHead(502).end('判决生成未完成，请稍后重试。')
 const start=answer.search(/^\s*(?:⚖️?\s*)?裁决[：:]/m)
 if(start<0)return res.writeHead(502).end('判决格式异常，请重试。')
 res.end(answer.slice(start))
 }catch{res.writeHead(502).end('云端暂时不可用，请稍后再试。')}finally{busy--}
 }catch{res.writeHead(400).end('请检查申请或服务配置。')}
}).listen(port,'0.0.0.0')
