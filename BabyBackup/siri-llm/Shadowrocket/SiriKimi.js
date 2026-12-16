// Siri-Kimi 2.1 | Shadowrocket http-request | Key only in script argument.
// SSE event names follow githubdulong/Script BabyBackup/siri-llm.
(function () {
  const config = {
    model: 'kimi-k3.1-pro',
    prompt: '优先给结论，使用简体中文和适合朗读的自然口语。一般问题用一到三句话，不用 Markdown。用户要求详细时可展开。没有实时数据时不要编造。',
    timeout: 30,
    historyPairs: 3, // 0 disables history. No disk storage.
    fallback: false, // true forwards the original request to Qianwen on failure
    debug: false
  };
  let done = false;
  const start = Date.now();
  function finish(result) {
    if (done) return;
    done = true;
    $done(result);
  }
  function fail(reason) {
    if (config.fallback) return finish({});
    finish(render('Kimi · ' + reason));
  }
  function text(m) {
    if (typeof m.content === 'string') return m.content.trim();
    if (!Array.isArray(m.content) || m.content.some(p => !p || typeof p.text !== 'string')) return '';
    return m.content.map(p => p.text).join('\n').trim();
  }
  try {
    const raw = $request.body;
    const input = (typeof raw === 'string' ? JSON.parse(raw) : raw).input;
    if (!Array.isArray(input)) return finish({});
    const turns = input.map(x => x && x.message)
      .filter(m => m && ['user','assistant'].includes(m.role));
    const last = turns.pop();
    if (!last || last.role !== 'user' || !text(last)) return finish({});
    const messages = [{ role:'user', content:text(last) }];
    // Only reuse complete pairs supplied in this request. Never join unrelated requests.
    for (let n=0; n<config.historyPairs && turns.length>=2; n++) {
      const assistant = turns.pop(), user = turns.pop();
      if (assistant.role !== 'assistant' || user.role !== 'user') break;
      let a = text(assistant);
      const q = text(user);
      try {
        const value = JSON.parse(a);
        if (typeof value.content === 'string') a = value.content;
      } catch (_) {}
      a = a.replace(/^Kimi\s*·\s*/, '').trim();
      if (!q || !a || q.length+a.length>3000) break;
      messages.unshift({role:'user',content:q},{role:'assistant',content:a});
    }
    const key = typeof $argument === 'string' ? $argument.trim() : '';
    if (!key || /\s/.test(key)) return fail('请检查脚本参数中的密钥。');
    messages.unshift({role:'system',content:config.prompt});
    $httpClient.post({
      url:'https://api.moonshot.cn/v1/chat/completions',
      timeout:config.timeout,
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify({model:config.model,reasoning_effort:'low',stream:false,messages})
    }, function(err,res,data) {
      if (done) return;
      const code = Number(res && (res.status || res.statusCode)) || 0;
      if (config.debug) {
        try { $notification.post('Siri-Kimi 2.1','HTTP '+code+' · '+(Date.now()-start)+' ms','历史轮数 '+((messages.length-2)/2)); } catch (_) {}
      }
      if (code===401 || code===403) return fail('请检查密钥和模型权限。');
      if (code===429) return fail('请求受限，请稍后再试。');
      if (code>=400) return fail('接口错误 HTTP '+code+'。');
      if (err || !code) return fail('网络请求失败，请稍后再试。');
      try {
        const obj = typeof data === 'string' ? JSON.parse(data) : data;
        const a = obj.choices[0].message.content;
        if (typeof a !== 'string' || !a.trim()) return fail('没有收到回答。');
        finish(render('Kimi · '+a.trim().split(key).join('[隐藏]')));
      } catch (_) { fail('无法解析回答。'); }
    });
  } catch (_) { finish({}); }
})();
function render(text) {
  const events = [
  "session.created",
  "session.response.created",
  "session.response.choices[].added",
  "session.response.choices[].items[].added",
  "session.response.choices[].items[].message.content[].added",
  "session.response.choices[].items[].message.content[].text.value.delta",
  "session.response.choices[].items[].message.content[].text.value.done",
  "session.response.choices[].items[].message.content[].done",
  "session.response.choices[].items[].done",
  "session.response.choices[].completed",
  "session.response.choices[].done",
  "session.response.done"
];
  const now = Math.floor(Date.now()/1000);
  const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
    let n=Math.floor(Math.random()*16);
    return (c==='x'?n:(n&3)|8).toString(16);
  });
  const id='sess_'+uuid();
  const response={notices:[],session_id:id,created_at:now,model:'qwenapp-apple-tqa',id:'resp_'+uuid().replace(/-/g,''),choices:[],object:'session.response'};
  const choice={output:[],id:'choice_'+uuid(),continue_url:'https://m.qianwen.com/',status:'incomplete'};
  const content=value=>({type:'text',text:{annotations:[],value}});
  const item=parts=>({type:'message',message:{role:'assistant',content:parts}});
  const value=JSON.stringify({content:text,suggestions:['','',''],summary:'Kimi'});
  const index={choice_index:0,item_index:0};
  const pos={...index,content_index:0};
  const answer=item([content(value)]);
  const complete={...choice,status:'completed',moderation:[],output:[answer]};
  const payload=[
    {id,object:'session',created_at:now,last_active_at:now,expires_at:now+600,expires_after:{seconds:600,anchor:'last_active_at'}},
    response,{index:0,choice},{choice_index:0,index:0,item:item([])},
    {...index,index:0,content:content('')},{...pos,delta:value},{...pos,value},
    {...index,index:0,content:content(value)},{choice_index:0,index:0,item:answer},
    {index:0,choice:complete},{index:0,choice:complete},{...response,choices:[complete]}
  ];
  const body=events.map((type,i)=>'event: '+type+'\ndata: '+JSON.stringify({type,[type]:payload[i]})+'\n\n').join('');
  return {response:{status:200,headers:{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache'},body}};
}
