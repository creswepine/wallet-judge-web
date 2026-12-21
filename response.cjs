module.exports=(records,fallback)=>{
 const items=records.map(r=>r.data||r)
 if(items.some(x=>x.error_msg||x.error_message))return ''
 const outputs=items.map(x=>x.outputs?.responseContent)
   .map(out=>typeof out==='string'?out:out?.verdict_document||out?.text||out?.content)
   .filter(s=>typeof s==='string'&&s.length)
 const final=outputs.findLast(s=>s.includes('首席判官')&&s.includes('行动建议')&&/裁决[：:]/.test(s))
 return final || (typeof fallback==='string'&&fallback.includes('首席判官')?fallback:outputs.join('')||fallback)
}
