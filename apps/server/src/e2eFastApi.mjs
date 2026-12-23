// prompt carries "S[a,b,...]": one step per main api request of that turn; the last step repeats.
import http from 'node:http'; import fs from 'node:fs';
const count = new Map(); const L=process.argv[3];
const textOf = c => typeof c==='string'?c:(c??[]).map(b=>b.type==='text'?b.text:'').join('\n');
const U='anthropic-ratelimit-unified-'; const sleep=ms=>new Promise(r=>setTimeout(r,ms));
http.createServer((q,res)=>{let raw='';q.on('data',c=>raw+=c);q.on('end',async()=>{
 const json=(code,o,h={})=>{res.writeHead(code,{'content-type':'application/json',...h});res.end(JSON.stringify(o));};
 if(!q.url.startsWith('/v1/messages')||q.url.includes('count_tokens')) return json(200,q.url.includes('count')?{input_tokens:10}:{data:[]});
 const b=JSON.parse(raw); const main=!!b.tools?.length;
 const users=(b.messages??[]).filter(m=>m.role==='user').map(m=>textOf(m.content)); 
 const all=[...users.join('\n').matchAll(/(\w+) S\[([\w,]+)\]/g)]; const hit=main?all.at(-1):undefined;
 let step='std',n=0; if(hit){const k=hit[0]+all.length; n=count.get(k)??0; count.set(k,n+1); const s=hit[2].split(','); step=s[Math.min(n,s.length-1)];}
 fs.appendFileSync(L,JSON.stringify({t:new Date().toISOString().slice(11,23),main,id:hit?.[1],n,step:main?step:'aux',speed:b.speed??null,model:b.model})+'\n');
 const err=(code,type,message,h)=>json(code,{type:'error',error:{type,message}},h);
 const reset=String(Math.floor(Date.now()/1000)+86400);
 if(main&&step==='credits') return err(429,'rate_limit_error','Usage credits are required for fast mode.',{[U+'status']:'allowed',[U+'overage-status']:'rejected',[U+'overage-disabled-reason']:'out_of_credits',[U+'reset']:reset});
 if(main&&step==='cool') return err(429,'rate_limit_error','Fast mode rate limited.',{'retry-after':'900'});
 if(main&&step==='bad') return err(400,'invalid_request_error','Made-up bad request.');
 if(main&&step==='slowstd') await sleep(12000);
 const speed=step.endsWith('fast')?'fast':'standard';
 const usage={input_tokens:10,output_tokens:5,cache_creation_input_tokens:0,cache_read_input_tokens:0,speed};
 if(step.includes('nospd')) delete usage.speed;
 const tool=main&&step.startsWith('tool'); const block=tool?{type:'tool_use',id:'toolu_'+Math.random().toString(36).slice(2),name:'Bash',input:{}}:{type:'text',text:''};
 const inp=step.startsWith('toolbg')?{command:'sleep 6',description:'Wait in the background',run_in_background:true}:{command:step.includes('slow')?'sleep 9':'sleep 1',description:'Wait a moment'}; const text=main?`Reply served ${speed==='fast'?'fast':'at standard speed'}.`:'Fast check';
 const m={id:'msg_'+Date.now()+Math.random().toString(36).slice(2),type:'message',role:'assistant',model:b.model,content:[],stop_reason:null,stop_sequence:null,usage};
 const stop=tool?'tool_use':'end_turn';
 if(!b.stream) return json(200,{...m,content:[tool?{...block,input:inp}:{type:'text',text}],stop_reason:stop});
 res.writeHead(200,{'content-type':'text/event-stream'}); const s=(t,o)=>res.write(`event: ${t}\ndata: ${JSON.stringify({type:t,...o})}\n\n`);
 s('message_start',{message:m});s('content_block_start',{index:0,content_block:block});s('content_block_delta',{index:0,delta:tool?{type:'input_json_delta',partial_json:JSON.stringify(inp)}:{type:'text_delta',text}});s('content_block_stop',{index:0});s('message_delta',{delta:{stop_reason:stop,stop_sequence:null},usage});s('message_stop',{});res.end();
});}).listen(+process.argv[2],'127.0.0.1');
