import { hex } from './core.mjs?v=0.6.0';
import { scanBitmap,VIDEO_WIDTH,VIDEO_HEIGHT } from './dual.mjs?v=0.6.0';
import { pinStates } from './pins.mjs?v=0.6.0';
import { assemble } from './assembler.mjs?v=0.6.0';
const $=id=>document.getElementById(id), nf=n=>Math.round(n).toLocaleString('bs-BA');
const worker=new Worker(new URL('./worker.mjs?v=0.6.0',import.meta.url),{type:'module'});
const send=(type,args={})=>worker.postMessage({type,...args});
const speeds=[1,10,100,1000,10000,100000,1000000,12000000];
const speedLabel=rate=>rate===12000000?'Real-time (cilj)':`${nf(rate)} koraka/s`;
const binary=(n,bits)=>n==null?Array(bits/4).fill('––––').join(' '):n.toString(2).padStart(bits,'0').match(/.{4}/g).join(' ');
const element=(tag,content,klass)=>{const node=document.createElement(tag);node.textContent=content;if(klass)node.className=klass;return node;};
let screen='graphics',lastMode=null,lastChanges=-1,lastVideo=null,loadedName='',currentInspection=null,pilot=false,fighter=false,lastFrame=-1,lastDisplay=null;
const ctx=$('bitmap').getContext('2d',{alpha:false});
function updateScreen(view){screen=view;$('video-screen').hidden=view!=='graphics';$('text-screen').hidden=view!=='text';$('show-graphics').setAttribute('aria-pressed',String(view==='graphics'));$('show-text').setAttribute('aria-pressed',String(view==='text'));$('screen-size').textContent=view==='graphics'?'256 × 192 · 1 bpp':'I/O PORT 00';$('monitor-mode').textContent=view==='graphics'?'VRAM SCAN-OUT':'TERMINAL';$('display-note').textContent=view==='graphics'?'Monitor prikazuje sadržaj VRAM-a. Svaki oslikani piksel je rezultat instrukcija CPU 2.':'Tekst sa I/O porta 00 koji šalje stvarni Z80 guest program.';}
$('show-graphics').onclick=()=>updateScreen('graphics');$('show-text').onclick=()=>updateScreen('text');
$('run').onclick=()=>send('start');$('pause').onclick=()=>send('pause');$('reset').onclick=()=>send('reset');
$('profile').onchange=()=>{loadedName='';send('mode',{value:$('profile').value});};$('select-main').onclick=()=>send('select',{value:'main'});$('select-gpu').onclick=()=>send('select',{value:'gpu'});$('gpu-clock').onchange=()=>send('clock',{value:Number($('gpu-clock').value)});
$('program').onchange=()=>{loadedName='';send('program',{value:$('program').value});};
document.querySelectorAll('[data-key]').forEach(button=>button.onclick=()=>send('key',{value:button.dataset.key.charCodeAt(0)}));
window.addEventListener('keydown',event=>{if(!pilot||event.ctrlKey||event.metaKey||event.altKey||/INPUT|SELECT|TEXTAREA/.test(event.target.tagName))return;const key=event.key.toLowerCase();if((['w','a','s','d','r','q'].includes(key)||fighter&&key==='v')){event.preventDefault();send('key',{value:key.charCodeAt(0)});}});
$('set-breakpoint').onclick=()=>{const value=$('breakpoint').value.trim();if(!/^[0-9a-f]{1,4}$/i.test(value)){$('breakpoint-status').textContent='Unesi PC adresu kao 1–4 hex cifre.';return;}send('breakpoint',{value:parseInt(value,16)});};
$('clear-breakpoint').onclick=()=>{$('breakpoint').value='';send('breakpoint',{value:null});};
$('inspect-kind').onchange=()=>send('inspect',{kind:$('inspect-kind').value,offset:0});
$('inspect-prev').onclick=()=>{if(currentInspection)send('inspect',{kind:currentInspection.kind,offset:currentInspection.offset-32});};
$('inspect-next').onclick=()=>{if(currentInspection)send('inspect',{kind:currentInspection.kind,offset:currentInspection.offset+32});};
$('inspect-go').onclick=()=>{const value=$('inspect-jump').value.trim();if(!currentInspection||!/^[0-9a-f]{1,4}$/i.test(value)){$('inspect-note').textContent='Unesi 1–4 hex cifre.';return;}const offset=parseInt(value,16)-currentInspection.base;if(offset<0||offset>=currentInspection.length){$('inspect-note').textContent='Adresa nije unutar odabrane memorije.';return;}send('inspect',{kind:currentInspection.kind,offset});};
document.querySelectorAll('[data-step]').forEach(button=>button.onclick=()=>send('step',{kind:button.dataset.step}));
$('speed').oninput=()=>{const rate=speeds[Number($('speed').value)];$('speed-value').textContent=speedLabel(rate);send('speed',{value:rate});};
$('rom-file').onchange=async()=>{const file=$('rom-file').files[0];if(!file)return;if(!file.size||file.size>16384){$('rom-status').textContent='Greška: ROM mora biti između 1 i 16384 bajta.';return;}loadedName=file.name;send('load',{bytes:new Uint8Array(await file.arrayBuffer())});};
$('factory-rom').onclick=()=>{loadedName='';$('rom-file').value='';send('factory');};
for(const mode of ['single','dual'])$('assemble-'+mode).onclick=()=>{try{const bytes=assemble($('assembly').value);loadedName='Mini assembler';send('load',{bytes,mode});$('assembly-status').textContent=`Prevedeno ${bytes.length} B: ${Array.from(bytes.slice(0,32),b=>hex(b)).join(' ')}${bytes.length>32?' …':''}. Pokreni ili izvrši korak.`;}catch(e){$('assembly-status').textContent=e.message;}};
$('keyboard-input').oninput=()=>{const char=$('keyboard-input').value[0];if(char){const value=char.charCodeAt(0);if(value<128)send('key',{value});$('keyboard-input').value='';}};
const regFields=Object.entries({A:2,F:2,B:2,C:2,D:2,E:2,H:2,L:2,I:2,R:2,PC:4,SP:4,IX:4,IY:4});
const registers=new Map(regFields.map(([name,width])=>{const cell=element('div','');cell.append(element('span',name));const val=element('strong','0'.repeat(width));cell.append(val);$('registers').append(cell);return[name,val];}));
function makeCells(id,address){return Array.from({length:32},(_,index)=>{const cell=element('div','00');cell.title=`${hex(address+index,4)}h`;$(id).append(cell);return cell;});}
const memory=makeCells('memory',0x4000),videoMemory=makeCells('video-memory',0x8000),inspectMemory=makeCells('inspect-memory',0x4000);
const pins=new Map();for(const p of pinStates({bus:{address:null,data:null,driver:null,signals:{}},halted:false})){const pin=element('div','',`pin ${p.pin>20?'right':'left'}`);const n=element('span',String(p.pin),'pin-number'),name=element('span',p.name,'pin-name'),value=element('strong','—','pin-value');pin.append(n,name,value);const parent=$(p.pin<=20?'pins-left':'pins-right');if(p.pin<=20)parent.append(pin);else parent.prepend(pin);pins.set(p.pin,{pin,value});}
const chips=['CPU','ROM','RAM','TERMINAL','BRIDGE','VRAM','KEYBOARD'];
const stateName=(s,running)=>s.fault?'GREŠKA':s.halted?'HALT':running?'RADI':'PAUZA';
const renderMemory=(cells,bytes,address,base)=>cells.forEach((cell,i)=>{cell.textContent=hex(bytes[i]);cell.classList.toggle('nonzero',bytes[i]!==0);cell.classList.toggle('selected',address===base+i);});
function render(s){
  const d=s.dual,dual=!!d,gpu=dual&&s.selected==='gpu',b=s.bus,event=s.event;
  if(lastMode!==s.mode){lastMode=s.mode;updateScreen(dual?'graphics':'text');lastChanges=-1;lastVideo=null;}
  $('profile').value=s.mode;$('show-graphics').disabled=!dual;$('global-step').hidden=!dual;$('program-row').hidden=!dual;$('program').value=s.program;const isPilot=dual&&s.program==='pilot'&&!s.custom,isCube=dual&&s.program==='cube'&&!s.custom,isFighter=dual&&s.program==='fighter'&&!s.custom;pilot=isPilot||isCube||isFighter;fighter=isFighter;$('fighter-controls').hidden=!isFighter;$('pilot-controls').hidden=!isPilot;$('cube-controls').hidden=!isCube;document.querySelectorAll('[data-key]').forEach(b=>b.disabled=s.stopped);
  if(isFighter){const f=s.frameStats,all=!!f?.wireframe;$('fighter-view').textContent=(all?'Puni wireframe':'Skrivene linije uklonjene')+(f?` · ${f.edges}/${f.total} bridova`:' · 9 vrhova · 13 ploha');$('fighter-toggle').textContent=all?'Sakrij nevidljive (V)':'Prikaži sve (V)';$('fighter-toggle').setAttribute('aria-pressed',String(all));}
  $('dual-overview').hidden=!dual;$('clock-row').hidden=!dual;$('video-details').hidden=!dual;$('keyboard-input').disabled=!dual;
  $('status').textContent=s.fault?'GREŠKA':s.stopped?'HALT':s.breakHit!==null?'BREAK':s.running?'RADI':'PAUZA';$('status').dataset.state=s.fault?'fault':s.stopped||s.breakHit!==null?'halt':s.running?'running':'pause';
  $('run').disabled=s.running||s.stopped;$('pause').disabled=!s.running;
  document.querySelectorAll('[data-step]').forEach(button=>button.disabled=s.stopped||(button.dataset.step!=='global'&&s.halted));
  $('terminal').textContent=dual?d.main.text:s.text;$('cursor').hidden=s.stopped;
  $('ticks').textContent=nf(s.ticks);$('instructions').textContent=nf(s.instructions);$('opcode').textContent=s.opcode==null?'—':hex(s.opcode);$('instruction').textContent=s.instruction;$('instruction-address').textContent=hex(s.instructionAddress,4)+'h';
  $('measured').textContent='Izvrseno: '+nf(s.measured)+' CPU T/s · virtualno vrijeme: '+(100*s.realRatio).toFixed(0)+'% realnog · '+(s.fast?'brzi uzorkovani trag':'detaljni rezim');$('speed-value').textContent=speedLabel(s.rate);$('speed').value=String(speeds.indexOf(s.rate));$('frame-rate').hidden=!(isPilot||isCube||isFighter);$('frame-rate').textContent='Gotovi kadrovi: '+nf(s.frames)+' · '+s.fps.toFixed(1)+' fps (stvarno vrijeme)';
  $('cpu-chip-name').textContent=gpu?'CPU 2':'CPU 1';$('cpu-chip-label').textContent=gpu?'U2 · Z80 · '+d.clock.gpu/1e6+' MHz':'U1 · Z80 · 4 MHz';$('ram-chip-range').textContent=gpu?'2 KiB · 4000–47FF':'4 KiB · 4000–4FFF';$('ram-size').textContent=gpu?'32 / 2048 B':'32 / 4096 B';
  $('chip-BRIDGE').hidden=!dual;$('chip-VRAM').hidden=!gpu;$('chip-KEYBOARD').hidden=!dual||gpu;$('chip-TERMINAL').hidden=gpu;
  const target=b.target?.startsWith('BRIDGE')?'BRIDGE':b.target?.startsWith('KEY')?'KEYBOARD':b.target;
  for(const name of chips)$('chip-'+name).classList.toggle('active',name==='CPU'?!!event&&!s.halted&&!s.fault:target===name);
  $('decoder').classList.toggle('active',!!b.target);$('cpu-wire').classList.toggle('active',b.address!=null);$('bus-line').classList.toggle('active',!!b.target);
  $('target').textContent=b.target||'—';$('address').textContent=b.address==null?'ZZZZ':hex(b.address,4)+'h';$('data').textContent=b.data==null?'ZZ':hex(b.data)+'h';$('address-bin').textContent=binary(b.address,16);$('data-bin').textContent=binary(b.data,8);$('driver').textContent=b.driver?`Izvor: ${b.driver}`:'Nema aktivnog izlaza';
  $('phase').textContent=event?`${event.phase} · ${event.cycle}`:'—';
  $('explain').textContent=s.fault|| (s.halted?`${gpu?'CPU 2':'CPU 1'} · HALT — procesor je završio program.`:event?.summary||'Procesor je spreman za pokretanje.');
  $('why').textContent=s.fault?'Instrukcija ili stanje nije podržano.':s.halted?(dual?'Program je slanjem instrukcije HALT zaustavio ovaj procesor. Drugi CPU može nastaviti raditi.':`RAM[4000h] = ${hex(s.ram[0])}h; A = ${hex(s.reg.A)}h. Reset za novo pokretanje.`):event?.why||'Pokreni program ili izvrši prvi takt ručno.';
  if(target==='BRIDGE'&&event&&!s.halted){$('why').textContent=gpu?'Grafički procesor čita naredbe iz FIFO-a ili upisuje potvrdu. CPU 1 ima odvojenu sabirnicu.':'CPU 1 provjerava slobodno mjesto, šalje naredbu ili čita potvrdu grafičkog procesora.';}
  if(target==='VRAM'&&event&&!s.halted){$('why').textContent='CPU 2 pristupa vlastitoj video memoriji; scan-out samo čita njen sadržaj i pretvara bitove u piksele.';}
  for(const[name,width]of regFields)registers.get(name).textContent=hex(s.reg[name],width);
  renderMemory(memory,s.ram,b.address,0x4000);
  $('breakpoint-status').textContent=s.breakHit!==null?`Zaustavljeno prije PC=${hex(s.breakHit,4)}h.`:s.breakpoint===null?'Nema postavljenog breakpointa.':`Breakpoint: ${hex(s.breakpoint,4)}h · ${gpu?'CPU 2':'CPU 1'}`;
  currentInspection=s.inspection;$('inspect-kind').value=currentInspection.kind;$('inspect-kind').options[2].disabled=!dual;$('inspect-address').textContent=hex(currentInspection.address,4)+'h';$('inspect-prev').disabled=currentInspection.offset===0;$('inspect-next').disabled=currentInspection.offset+32>=currentInspection.length;$('inspect-note').textContent=`${currentInspection.kind} · ${nf(currentInspection.length)} B · ${hex(currentInspection.address,4)}h–${hex(currentInspection.address+31,4)}h`;renderMemory(inspectMemory,currentInspection.bytes,b.address,currentInspection.address);inspectMemory.forEach((cell,i)=>cell.title=hex(currentInspection.address+i,4)+'h');
  if($('pin-details').open)for(const p of pinStates(s)){const el=pins.get(p.pin);el.value.textContent=p.value;el.pin.classList.toggle('logic-high',p.modeled&&p.value==='1');el.pin.classList.toggle('logic-low',p.modeled&&p.value==='0');el.pin.classList.toggle('logic-z',p.value==='Z');el.pin.title=`${p.pin}: ${p.name} · ${p.dir}${p.modeled?'':' · nije modelirano'}`;}
  $('signals').replaceChildren(...Object.entries(b.signals).map(([name,value])=>element('span',`/${name} ${value}`,value===0?'active':'')));
  if($('trace-details').open){const events=s.trace;const signalNames=['M1','MREQ','IORQ','RD','WR','RFSH'];const nodes=[element('span','T')];for(let i=0;i<10-events.length;i++)nodes.push(element('span','—'));events.forEach(e=>nodes.push(element('span',String(e.tick%1000),'analyzer-tick')));for(const name of signalNames){nodes.push(element('span','/'+name));for(let i=0;i<10-events.length;i++)nodes.push(element('span','—'));events.forEach(e=>nodes.push(element('span',String(e.state.signals[name]),e.state.signals[name]===0?'analyzer-low':'analyzer-high')));} $('logic-analyzer').replaceChildren(...nodes);}
  $('trace').replaceChildren(...(dual?d.trace.slice().reverse().map(({id,time,event:e})=>element('div',`${time} · ${id==='gpu'?'CPU2':'CPU1'} · ${e.phase} · ${e.state.target||'—'} · ${hex(e.state.address,4)} / ${hex(e.state.data)}`)):s.trace.slice().reverse().map(e=>element('div',`${e.tick} · ${e.phase} · ${e.cycle} · ${e.state.target||'—'} · ${hex(e.state.address,4)} / ${hex(e.state.data)}`))));
  $('rom-status').textContent=s.custom?`Učitano: ${loadedName||'vlastiti ROM'}`:'Ugrađena demonstracija';
  if(dual){
    $('select-main').setAttribute('aria-pressed',String(!gpu));$('select-gpu').setAttribute('aria-pressed',String(gpu));$('main-state').textContent=stateName(d.main,s.running);$('gpu-state').textContent=stateName(d.gpu,s.running);$('main-ticks').textContent=nf(d.main.ticks)+' T';$('gpu-ticks').textContent=nf(d.gpu.ticks)+' T';$('gpu-clock').value=String(s.gpuPeriod);$('virtual-time').textContent=`${(d.time/20).toLocaleString('bs-BA',{maximumFractionDigits:2})} µs`;
    const q=d.bridge;$('fifo-fill').textContent=`${q.queue.length} / ${q.capacity}`;$('fifo-meter').style.setProperty('--fill',`${100*q.queue.length/q.capacity}%`);$('bridge-ack').textContent=`ACK ${hex(q.ack)}h`;$('bridge-detail').textContent=`FIFO: ${q.sent} poslano · ${q.received} primljeno · ${q.overflows} overflow · ${q.underflows} underflow`; $('video-writes').textContent=`${nf(d.videoWrites)} upisa`;renderMemory(videoMemory,d.video,gpu?b.address:null,0x8000);
    const stable=!!s.frameVideo;const display=stable?s.frameVideo:d.video;if(stable!==lastDisplay||(stable?s.frames!==lastFrame:d.videoChanges!==lastChanges)||!lastVideo||(d.videoChanges===0&&d.time===0)){const data=scanBitmap(display);ctx.putImageData(new ImageData(data,VIDEO_WIDTH,VIDEO_HEIGHT),0,0);lastChanges=d.videoChanges;lastFrame=s.frames;lastDisplay=stable;lastVideo=display;}
    $('keyboard-status').textContent=`Tastatura: ${d.keyboard.queued} znakova čeka · ${d.keyboard.dropped} odbačeno. Guest program čita portove 20h/21h.`;
  }
}
worker.onmessage=({data})=>render(data);worker.onerror=()=>{$('status').textContent='WORKER GREŠKA';$('status').dataset.state='fault';$('explain').textContent='Web Worker se nije mogao pokrenuti. Otvori stranicu preko HTTP(S), ne direktno kao datoteku.';};
$('pin-details').ontoggle=()=>{if($('pin-details').open)send('select',{value:$('select-gpu').getAttribute('aria-pressed')==='true'?'gpu':'main'});};
$('trace-details').ontoggle=()=>{if($('trace-details').open)send('select',{value:$('select-gpu').getAttribute('aria-pressed')==='true'?'gpu':'main'});};
