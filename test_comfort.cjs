const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync(__dirname+'/comfort.js','utf8');assert(fs.readFileSync(__dirname+'/pet.html','utf8').includes(code));
function boot(store=new Map(),offline=false){
 let now=1000000,settings={quiet_until:0},events=0;const nodes=new Map(),timers=[],requests=[];
 class Node{constructor(){this.value='';this.hidden=false;this.children=[];this.handlers={};this.classes=new Set();this.classList={add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),toggle:(k,v)=>v?this.classes.add(k):this.classes.delete(k)};}setAttribute(k,v){this[k]=v;}append(...v){this.children.push(...v);}replaceChildren(){this.children=[];}focus(){}addEventListener(k,v){this.handlers[k]=v;}}
 const el=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
 class Clock extends Date{static now(){return now;}}
 const context=vm.createContext({document:{getElementById:el,createElement:()=>new Node(),body:el('body'),dispatchEvent(){events++;}},Event:class{},Date:Clock,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},setInterval:fn=>timers.push(fn),fetch:async(url,opt)=>{assert.equal(url,'/comfort.json');requests.push({url,opt});if(offline)throw Error();if(opt.method==='POST'){const {minutes}=JSON.parse(opt.body);settings={quiet_until:minutes?now/1000+minutes*60:0};}return{ok:true,json:async()=>settings};}});
 vm.runInContext(code,context);
 return{el,store,context,requests,click:id=>el(id).handlers.click(),submit:()=>el('comfortWorryForm').handlers.submit({preventDefault(){}}),advance:ms=>{now+=ms;timers.forEach(f=>f());},events:()=>events};
}
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 let a=boot();await flush();a.click('comfortSettle');assert.equal(a.el('comfortSettlePanel').hidden,false);a.advance(60001);assert.match(a.el('comfortSettleText').textContent,/No need to feel/);assert(a.el('comfortOrb').classes.has('still'));
 a.click('comfortWorry');assert.equal(a.el('comfortSettlePanel').hidden,true);a.el('comfortWorryText').value='<b>private worry</b>';a.submit();assert.equal(a.el('comfortWorryList').children[0].children[0].textContent,'<b>private worry</b>');
 a.el('comfortWorryText').value='Another worry';a.click('comfortAction');a.el('comfortActionText').value='Ask one question';a.click('comfortSaveAction');assert.equal(a.el('comfortWorryCount').textContent,'(2)');
 a=boot(a.store);await flush();assert.equal(a.el('comfortWorryCount').textContent,'(2)');a.el('comfortFavorites').value='Tea\nSunshine';a.click('comfortSaveFavorites');assert.match(a.el('comfortSuggestion').textContent,/Tea/);a.click('comfortSuggest');assert.match(a.el('comfortSuggestion').textContent,/Sunshine/);
 a.click('comfortQuiet');await flush();assert.equal(a.context.pickleQuiet,true);assert(a.el('body').classes.has('quiet'));assert(a.events()>0);assert(!JSON.stringify(a.requests).includes('private worry'));
 a.advance(1800001);await flush();assert.equal(a.context.pickleQuiet,false);a.click('comfortQuiet');await flush();a.click('comfortQuiet');await flush();assert.equal(a.context.pickleQuiet,false);
 const b=boot(new Map(),true);await flush();assert.match(b.el('comfortQuietStatus').textContent,/may still be active/);
 console.log('Passed: settle/stop, one panel at a time, local worry persistence and safe rendering, chosen pleasures, shared quiet on/off/expiry, and network-error honesty.');
})().catch(e=>{console.error(e);process.exitCode=1;});
