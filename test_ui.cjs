const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const page=fs.readFileSync(__dirname+'/pet.html','utf8');
const script=page.match(/<script>([\s\S]*?)<\/script>/)[1];
class Element {
 constructor(){this.children=[];this.style={setProperty(){}};this.attrs={};this.classList={add(){},remove(){}};this.textContent='';}
 setAttribute(k,v){this.attrs[k]=v;} append(...els){this.children.push(...els);} replaceChildren(){this.children=[];} addEventListener(){}
}
const els=new Map(); const get=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id);};
const context=vm.createContext({document:{getElementById:get,createElement:()=>new Element()},Date,Number,setTimeout:()=>0,clearTimeout(){},setInterval(){},AbortController,fetch:()=>new Promise(()=>{})});
vm.runInContext(script+'\nthis.testAPI={currentMood,quotaWindows,windowLabel,render};',context);
const {currentMood,windowLabel,render}=context.testAPI;
const now=Date.parse('2026-12-26T12:00:00Z');
const data={tokens:{total_tokens:1234,input_tokens:1000,output_tokens:234,cached_input_tokens:500},session_count:2,last_recorded_activity:'2026-12-26T11:59:00Z',quota_observed_at:'2026-12-26T11:59:00Z',quota_snapshot:{primary:{used_percent:85,window_minutes:300,resets_at:now/1000+3600}},cost:null};
assert.equal(currentMood(data,now),'panic');
assert.equal(currentMood({...data,quota_observed_at:'2026-12-26T09:00:00Z'},now),'coding');
assert.equal(currentMood({...data,quota_snapshot:{}},now),'coding');
assert.equal(currentMood({last_recorded_activity:'2026-12-26T11:30:00Z'},now),'chill');
assert.equal(currentMood({last_recorded_activity:'2026-12-26T09:00:00Z'},now),'sleeping');
assert.equal(currentMood({},now),'unknown');
assert.equal(currentMood({last_recorded_activity:'garbage'},now),'unknown');
assert.equal(windowLabel(300),'5-hour window');assert.equal(windowLabel(10080),'7-day window');assert.equal(windowLabel(undefined),'Window unavailable');
render(data);assert.equal(get('t_total').textContent,'1,234');assert.equal(get('sessions').textContent,'2');assert.equal(get('quotas').children.length,1);
render({tokens:{},quota_snapshot:{}});assert.equal(get('t_total').textContent,'Unavailable');assert.equal(get('quotas').children.length,1);assert.match(get('quotas').children[0].textContent,/No quota/);
assert.match(page,/Cost<b>Unavailable/);assert.match(page,/prefers-reduced-motion/);assert(!/<(?:script|link|img)[^>]+(?:src|href)=["']https?:\/\//.test(page));
new vm.Script(fs.readFileSync(__dirname+'/notch.html','utf8').match(/<script>([\s\S]*?)<\/script>/)[1]);
console.log('Passed: mood thresholds, stale quota, missing data, quota windows, token rendering, quota clearing, honest costs, local assets, and both scripts parse.');
