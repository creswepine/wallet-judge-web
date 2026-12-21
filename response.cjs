module.exports=(records,fallback)=>{
 const items=records.map(r=>r.data||r)
 const error=items.find(x=>x.error_msg||x.error_message)
 if(error)return '调用未完成 '+(error.error_msg||error.error_message)
 const out=items.find(x=>x.outputs?.responseContent)?.outputs.responseContent
 if(typeof out==='string')return out
 return out?.verdict_document||out?.text||out?.content||fallback
}
