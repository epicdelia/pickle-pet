/* Local-only focus companion. No requests, telemetry, or inferred productivity. */
(() => {
 'use strict';
 const KEY='pickle-pet-focus-v1';
 const el=id=>document.getElementById(id);
 const defaults=()=>({task:'',done:'',step:'',thoughts:[],was:'',returnStep:'',onBreak:false,completed:false,checkEvery:10,timer:null,prompt:null});
 const text=(v,n=300)=>typeof v==='string'?v.slice(0,n):'';
 function normalize(raw){
  const s=defaults();if(!raw||typeof raw!=='object')return s;
  for(const k of ['task','done','step','was','returnStep'])s[k]=text(raw[k]);
  s.thoughts=Array.isArray(raw.thoughts)?raw.thoughts.filter(t=>typeof t==='string').slice(0,100).map(t=>text(t)):[];
  s.onBreak=raw.onBreak===true;s.completed=raw.completed===true;
  s.checkEvery=[0,5,10,20].includes(raw.checkEvery)?raw.checkEvery:10;
  s.prompt=['check','ended'].includes(raw.prompt)?raw.prompt:null;
  const t=raw.timer;
  if(t&&['running','paused'].includes(t.status)&&[120000,600000].includes(t.duration)&&Number.isFinite(t.remaining)&&t.remaining>=0&&t.remaining<=t.duration&&Number.isFinite(t.end)&&Number.isFinite(t.checkAt))s.timer={status:t.status,duration:t.duration,remaining:t.remaining,end:t.end,checkAt:t.checkAt};
  return s;
 }
 let state=defaults();
 try{const saved=localStorage.getItem(KEY);if(saved)state=normalize(JSON.parse(saved));}catch(e){storageError();}
 function storageError(){el('focusStorage').hidden=false;el('focusStorage').textContent='Browser storage is unavailable or unreadable. Keep this page open; changes may not survive a reload.';}
 function save(){try{localStorage.setItem(KEY,JSON.stringify(state));}catch(e){storageError();}}
 function say(message){el('focusMessage').textContent=message;}
 function nextCheck(now){return state.checkEvery?now+state.checkEvery*60000:0;}
 function remaining(now=Date.now()){return state.timer?Math.max(0,state.timer.status==='running'?state.timer.end-now:state.timer.remaining):600000;}
 function fields(){for(const [id,k]of [['focusTask','task'],['focusDone','done'],['focusStep','step'],['focusWas','was'],['focusReturnStep','returnStep']])el(id).value=state[k];el('focusCheckEvery').value=String(state.checkEvery);}
 function render(){
  const t=state.timer;const secs=Math.ceil(remaining()/1000);el('focusTimer').textContent=String(Math.floor(secs/60)).padStart(2,'0')+':'+String(secs%60).padStart(2,'0');
  el('focusTimerLabel').textContent=t?(t.duration===120000?'Two-minute beginning':'Ten-minute focus'):'A little time to begin';
  el('focusTimerState').textContent=state.onBreak?'On a break. Your next step is safe here.':t?(t.status==='paused'?'Paused. Resume whenever you want.':'One small step. This is an invitation, not a test.'):'Optional timer. Stopping early is allowed.';
  el('focusPause').hidden=!t;el('focusStop').hidden=!t;el('focusPause').textContent=t?.status==='paused'?'Resume timer':'Pause timer';
  el('focusTwo').disabled=!!t;el('focusTen').disabled=!!t;
  el('focusCheck').hidden=!state.prompt;el('focusCheckText').textContent=state.prompt==='ended'?'Time is up. Continue, make it smaller, or take a break?':'Still on this, stuck, or taking a break?';
  el('focusStill').textContent=state.prompt==='ended'?'Another 10 minutes':'Still on it';
  el('focusReturn').hidden=!state.onBreak;el('focusWin').hidden=!state.completed;
  el('focusWinText').textContent=state.completed?`You finished: ${state.task}. No streak to maintain. Choose what feels right next.`:'';
  el('focusComplete').disabled=!state.task.trim()||state.completed;
  el('focusParkCount').textContent=`(${state.thoughts.length})`;el('focusParkEmpty').hidden=state.thoughts.length>0;
 }
 function parking(){const list=el('focusParkList');list.replaceChildren();state.thoughts.forEach((thought,index)=>{const li=document.createElement('li'),span=document.createElement('span'),button=document.createElement('button');span.textContent=thought;button.textContent='Handled';button.setAttribute('aria-label',`Mark parked thought handled: ${thought}`);button.addEventListener('click',()=>{state.thoughts.splice(index,1);save();parking();render();say('One thought handled. Your current task is still here.');});li.append(span,button);list.append(li);});}
 function requireTask(){if(state.task.trim())return true;say('First, name one small thing you want to work on.');el('focusTask').focus();return false;}
 function start(minutes){if(!requireTask())return;state.completed=false;state.onBreak=false;state.prompt=null;const now=Date.now(),duration=minutes*60000;state.timer={status:'running',duration,remaining:duration,end:now+duration,checkAt:nextCheck(now)};save();render();say(`${minutes} minutes, just to begin. Next: ${state.step||state.task}`);}
 function pause(){const t=state.timer;if(!t)return;if(t.status==='running'){t.remaining=remaining();t.status='paused';t.checkAt=0;}else{t.status='running';t.end=Date.now()+t.remaining;t.checkAt=nextCheck(Date.now());state.onBreak=false;}state.prompt=null;save();render();}
 function help(){if(!requireTask())return;if(!state.step.trim()){state.step=`Open what you need for “${state.task}” and identify the first small change.`.slice(0,300);el('focusStep').value=state.step;}save();say('Make this action small enough for two minutes. Edit it if needed, then choose “Try 2 minutes.”');el('focusStep').focus();}
 function dismiss(){state.prompt=null;if(state.timer?.status==='running')state.timer.checkAt=nextCheck(Date.now());save();render();}
 function openBreak(){if(state.timer?.status==='running')pause();dismiss();if(!state.was)state.was=state.task;if(!state.returnStep)state.returnStep=state.step;fields();el('focusBreak').open=true;el('focusReturnStep').focus();save();say('Leave a breadcrumb for future you. A few words are enough.');}
 function clock(){if(globalThis.pickleQuiet){render();return;}const t=state.timer;if(t?.status==='running'){const now=Date.now();if(remaining(now)===0){state.timer=null;state.prompt='ended';save();say('That’s the timer, not a deadline. You get to choose what happens next.');}else if(!state.prompt&&t.checkAt&&now>=t.checkAt){state.prompt='check';t.checkAt=0;save();}}render();}
 for(const [id,k]of [['focusTask','task'],['focusDone','done'],['focusStep','step'],['focusWas','was'],['focusReturnStep','returnStep']])el(id).addEventListener('input',()=>{state[k]=el(id).value.slice(0,300);if(k==='task')state.completed=false;save();render();});
 el('focusCheckEvery').addEventListener('change',()=>{state.checkEvery=Number(el('focusCheckEvery').value);if(state.timer?.status==='running')state.timer.checkAt=nextCheck(Date.now());if(!state.checkEvery&&state.prompt==='check')state.prompt=null;save();render();});
 el('focusHelp').addEventListener('click',help);
 el('focusTwo').addEventListener('click',()=>start(2));el('focusTen').addEventListener('click',()=>start(10));el('focusPause').addEventListener('click',pause);
 el('focusStop').addEventListener('click',()=>{state.timer=null;state.prompt=null;save();render();say('Session ended. You haven’t lost any progress.');});
 el('focusDistracted').addEventListener('click',()=>{say(state.task?`Welcome back. Just this: ${state.step||state.task}${state.done?' · Done means: '+state.done:''}`:'Welcome back. Name one small task; we’ll start there.');el(state.task?'focusStep':'focusTask').focus();});
 el('focusComplete').addEventListener('click',()=>{if(!requireTask())return;state.completed=true;state.timer=null;state.prompt=null;state.onBreak=false;save();render();say('You did the thing. The lab is quietly delighted.');el('stage').classList.add('celebrating');setTimeout(()=>el('stage').classList.remove('celebrating'),2300);});
 el('focusNext').addEventListener('click',()=>{state.task='';state.done='';state.step='';state.was='';state.returnStep='';state.completed=false;state.onBreak=false;state.timer=null;state.prompt=null;save();fields();render();say('A fresh small task. No need to plan the whole day.');el('focusTask').focus();});
 for(const id of ['focusWinBreak','focusCheckBreak'])el(id).addEventListener('click',openBreak);
 el('focusSaveBreak').addEventListener('click',()=>{if(state.timer?.status==='running')pause();state.onBreak=true;state.prompt=null;save();render();say(`Break time. Your return step: ${state.returnStep||state.step||'Choose one small action when you return.'}`);});
 el('focusReturn').addEventListener('click',()=>{state.onBreak=false;if(state.returnStep.trim()){state.step=state.returnStep;el('focusStep').value=state.step;}save();render();say(`Welcome back. You were ${state.was||state.task||'taking a breather'}. Next: ${state.returnStep||state.step||'choose one small action'}. Resume the timer only if you want to.`);});
 el('focusStill').addEventListener('click',()=>{if(state.prompt==='ended')start(10);else{dismiss();say('Carry on. I’ll keep the lab quiet.');}});
 el('focusStuck').addEventListener('click',()=>{if(state.timer?.status==='running')pause();dismiss();help();});el('focusDismiss').addEventListener('click',dismiss);
 el('focusParkForm').addEventListener('submit',event=>{event.preventDefault();const thought=el('focusThought').value.trim();if(!thought)return;if(state.thoughts.length>=100){say('The parking lot has 100 thoughts. Mark a few handled to make room.');return;}state.thoughts.push(thought.slice(0,300));el('focusThought').value='';save();parking();render();say('Parked safely. Back to your one small step whenever you’re ready.');});
 document.addEventListener('picklequietchange',()=>{if(globalThis.pickleQuiet){if(state.timer?.status==='running')pause();state.prompt=null;save();render();}});
 fields();parking();clock();
 if(state.onBreak){el('focusBreak').open=true;say(`Your way back: ${state.returnStep||state.step||'Choose a small next action.'}`);}
 else if(state.task&&!state.prompt)say(`Welcome back. Next: ${state.step||state.task}`);
 setInterval(clock,1000);document.addEventListener('visibilitychange',clock);
})();
