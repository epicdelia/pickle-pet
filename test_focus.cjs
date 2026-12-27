const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const code=fs.readFileSync(__dirname+'/focus.js','utf8');
const page=fs.readFileSync(__dirname+'/pet.html','utf8');
assert(page.includes(code),'Served HTML must contain current focus source');
const KEY='pickle-pet-focus-v1';
function boot(storage=new Map(),initial=1000000,broken=false){
 let now=initial;const elements=new Map(),intervals=[];
 class Element{constructor(){this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.open=false;this.children=[];this.handlers={};this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)};} addEventListener(t,fn){this.handlers[t]=fn;}focus(){this.focused=true;}append(...nodes){this.children.push(...nodes);}replaceChildren(){this.children=[];}setAttribute(k,v){this[k]=v;}}
 const el=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
 const context=vm.createContext({document:{getElementById:el,createElement:()=>new Element(),addEventListener(){}},localStorage:{getItem:k=>{if(broken)throw Error();return storage.get(k)||null;},setItem:(k,v)=>{if(broken)throw Error();storage.set(k,v);}},Date:{now:()=>now},setInterval:fn=>intervals.push(fn),setTimeout(){},Number,JSON});
 vm.runInContext(code,context);
 return {el,storage,input:(id,value)=>{el(id).value=value;el(id).handlers.input();},click:id=>el(id).handlers.click(),advance:ms=>{now+=ms;intervals.forEach(fn=>fn());},choose:value=>{el('focusCheckEvery').value=String(value);el('focusCheckEvery').handlers.change();},submit:()=>el('focusParkForm').handlers.submit({preventDefault(){}}),state:()=>JSON.parse(storage.get(KEY)),now:()=>now};
}
let app=boot();app.click('focusTen');assert(!app.storage.has(KEY),'No timer without a task');
app.input('focusTask','Fix login');app.input('focusDone','Button opens sign-in');app.click('focusHelp');assert.match(app.el('focusStep').value,/Fix login/);
app.click('focusTwo');app.advance(30000);assert.equal(app.el('focusTimer').textContent,'01:30');
app.click('focusPause');app.advance(100000);assert.equal(app.el('focusTimer').textContent,'01:30','Paused timer does not elapse');
app=boot(app.storage,app.now());assert.equal(app.el('focusTimer').textContent,'01:30','Pause survives reload');app.click('focusPause');app.advance(90001);assert.equal(app.state().prompt,'ended');assert.equal(app.state().timer,null);
app.click('focusDismiss');app.advance(100000);assert.equal(app.state().prompt,null,'No repeated expiry nag');
app.choose(5);app.click('focusTen');app.advance(300001);assert.equal(app.state().prompt,'check');app.click('focusStill');assert.equal(app.state().prompt,null);
app.el('focusThought').value='<script>not executable</script>';app.submit();assert.equal(app.state().task,'Fix login');assert.equal(app.el('focusParkList').children[0].children[0].textContent,'<script>not executable</script>');
app.advance(300001);app.click('focusCheckBreak');app.input('focusWas','Editing login handler');app.input('focusReturnStep','Run the login test');app.click('focusSaveBreak');
app=boot(app.storage,app.now()+3600000);assert.equal(app.state().onBreak,true);assert.match(app.el('focusMessage').textContent,/Run the login test/);app.click('focusReturn');assert.equal(app.state().onBreak,false);
app.click('focusDistracted');assert.match(app.el('focusMessage').textContent,/Done means: Button opens sign-in/);
app.click('focusComplete');assert.equal(app.state().completed,true);assert.equal(app.el('focusWin').hidden,false);assert(app.el('stage').classes.has('celebrating'));app.click('focusNext');assert.equal(app.state().task,'');assert.equal(app.state().thoughts.length,1,'New task preserves parked thoughts');
app=boot();app.input('focusTask','Read code');app.click('focusTen');app.advance(20000);app.click('focusCheckBreak'); // open break must pause running timer
assert.equal(app.state().timer.status,'paused');app.input('focusReturnStep','Read line 20');app.click('focusSaveBreak');const left=app.state().timer.remaining;
app=boot(app.storage,app.now()+3600000);assert.equal(app.state().timer.remaining,left);assert.equal(app.state().timer.status,'paused');app.click('focusReturn');assert.equal(app.state().timer.status,'paused','Return never auto-resumes');
app.click('focusPause');app.choose(0);app.advance(300000);assert.equal(app.state().prompt,null,'Check-ins can be disabled');
const failed=boot(new Map(),0,true);assert.equal(failed.el('focusStorage').hidden,false);failed.input('focusTask','Still usable');failed.click('focusTwo');assert.equal(failed.el('focusTimer').textContent,'02:00');
const bad=boot(new Map([[KEY,JSON.stringify({timer:{status:'running',end:0},thoughts:'bad'})]]));assert.equal(bad.el('focusTimer').textContent,'10:00');
assert(!/\b(fetch|XMLHttpRequest|WebSocket|Notification)\s*\(/.test(code));
console.log('Passed: task guard, two-minute start, timer pause/resume/reload/expiry, check-ins, break recovery, distraction capture, re-entry, celebration, new task, storage failure, malformed state, and no network calls.');
