import { hex } from './core.mjs';
import { scanBitmap,VIDEO_WIDTH,VIDEO_HEIGHT } from './dual.mjs';
const $=id=>document.getElementById(id), nf=n=>Math.round(n).toLocaleString('bs-BA');
const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
const send=(type,args={})=>worker.postMessage({type,...args});
const speeds=[1,10,100,1000,10000,100000,1000000,12000000];
const speedLabel=rate=>rate===12000000?'Maksimum (cilj)':`${nf(rate)} koraka/s`;
const binary=(n,bits)=>n==null?Array(bits/4).fill('––––').join(' '):n.toString(2).padStart(bits,'0').match(/.{4}/g).join(' ');
const element=(tag,content,klass)=>{const node=document.createElement(tag);node.textContent=content;if(klass)node.className=klass;return node;};
let screen='graphics',lastMode=null,lastChanges=-1,lastVideo=null,loadedName='';
const ctx=$('bitmap').getContext('2d',{alpha:false});
function updateScreen(view){screen=view;$('video-screen').hidden=view!=='graphics';$('text-screen').hidden=view!=='text';$('show-graphics').setAttribute('aria-pressed',String(view==='graphics'));$('show-text').setAttribute('aria-pressed',String(view==='text'));$('screen-size').textContent=view==='graphics'?'256 × 192 · 1 bpp':'I/O PORT 00';$('monitor-mode').textContent=view==='graphics'?'VRAM SCAN-OUT':'TERMINAL';$('display-note').textContent=view==='graphics'?'Monitor prikazuje sadržaj VRAM-a. Svaki oslikani piksel je rezultat instrukcija CPU 2.':'Tekst sa I/O porta 00 koji šalje stvarni Z80 guest program.';}
$('show-graphics').onclick=()=>updateScreen('graphics');$('show-text').onclick=()=>updateScreen('text');
$('run').onclick=()=>send('start');$('pause').onclick=()=>send('pause');$('reset').onclick=()=>send('reset');
$('profile').onchange=()=>{loadedName='';send('mode',{value:$('profile').value});};$('select-main').onclick=()=>send('select',{value:'main'});$('select-gpu').onclick=()=>send('select',{value:'gpu'});$('gpu-clock').onchange=()=>send('clock',{value:Number($('gpu-clock').value)});
document.querySelectorAll('[data-step]').forEach(button=>button.onclick=()=>send('step',{kind:button.dataset.step}));
$('speed').oninput=()=>{const rate=speeds[Number($('speed').value)];$('speed-value').textContent=speedLabel(rate);send('speed',{value:rate});};
$('rom-file').onchange=async()=>{const file=$('rom-file').files[0];if(!file)return;if(!file.size||file.size>16384){$('rom-status').textContent='Greška: ROM mora biti između 1 i 16384 bajta.';return;}loadedName=file.name;send('load',{bytes:new Uint8Array(await file.arrayBuffer())});};
$('factory-rom').onclick=()=>{loadedName='';$('rom-file').value='';send('factory');};
$('keyboard-input').oninput=()=>{const char=$('keyboard-input').value[0];if(char){const value=char.charCodeAt(0);if(value<128)send('key',{value});$('keyboard-input').value='';}};
const regFields=Object.entries({A:2,F:2,B:2,C:2,D:2,E:2,H:2,L:2,I:2,R:2,PC:4,SP:4,IX:4,IY:4});
const registers=new Map(regFields.map(([name,width])=>{const cell=element('div','');cell.append(element('span',name));const val=element('strong','0'.repeat(width));cell.append(val);$('registers').append(cell);return[name,val];}));
function makeCells(id,address){return Array.from({length:32},(_,index)=>{const cell=element('div','00');cell.title=`${hex(address+index,4)}h`;$(id).append(cell);return cell;});}
const memory=makeCells('memory',0x4000),videoMemory=makeCells('video-memory',0x8000);
const chips=['CPU','ROM','RAM','TERMINAL','BRIDGE','VRAM','KEYBOARD'];
const stateName=(s,running)=>s.fault?'GREŠKA':s.halted?'HALT':running?'RADI':'PAUZA';
const renderMemory=(cells,bytes,address,base)=>cells.forEach((cell,i)=>{cell.textContent=hex(bytes[i]);cell.classList.toggle('nonzero',bytes[i]!==0);cell.classList.toggle('selected',address===base+i);});
function render(s){
  const d=s.dual,dual=!!d,gpu=dual&&s.selected==='gpu',b=s.bus,event=s.event;
  if(lastMode!==s.mode){lastMode=s.mode;updateScreen(dual?'graphics':'text');lastChanges=-1;lastVideo=null;}
  $('profile').value=s.mode;$('show-graphics').disabled=!dual;$('global-step').hidden=!dual;
  $('dual-overview').hidden=!dual;$('clock-row').hidden=!dual;$('video-details').hidden=!dual;$('keyboard-input').disabled=!dual;
  $('status').textContent=s.fault?'GREŠKA':s.stopped?'HALT':s.running?'RADI':'PAUZA';$('status').dataset.state=s.fault?'fault':s.stopped?'halt':s.running?'running':'pause';
  $('run').disabled=s.running||s.stopped;$('pause').disabled=!s.running;
  document.querySelectorAll('[data-step]').forEach(button=>button.disabled=s.stopped||(button.dataset.step!=='global'&&s.halted));
  $('terminal').textContent=dual?d.main.text:s.text;$('cursor').hidden=s.stopped;
  $('ticks').textContent=nf(s.ticks);$('instructions').textContent=nf(s.instructions);$('opcode').textContent=s.opcode==null?'—':hex(s.opcode);$('instruction').textContent=s.instruction;$('instruction-address').textContent=hex(s.instructionAddress,4)+'h';
  $('measured').textContent=`Izvršeno: ${nf(s.measured)} CPU T/s · brzina prikaza ne mijenja redoslijed takta`;$('speed-value').textContent=speedLabel(s.rate);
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
  $('signals').replaceChildren(...Object.entries(b.signals).map(([name,value])=>element('span',`/${name} ${value}`,value===0?'active':'')));
  $('trace').replaceChildren(...(dual?d.trace.slice().reverse().map(({id,time,event:e})=>element('div',`${time} · ${id==='gpu'?'CPU2':'CPU1'} · ${e.phase} · ${e.state.target||'—'} · ${hex(e.state.address,4)} / ${hex(e.state.data)}`)):s.trace.slice().reverse().map(e=>element('div',`${e.tick} · ${e.phase} · ${e.cycle} · ${e.state.target||'—'} · ${hex(e.state.address,4)} / ${hex(e.state.data)}`))));
  $('rom-status').textContent=s.custom?`Učitano: ${loadedName||'vlastiti ROM'}`:'Ugrađena demonstracija';
  if(dual){
    $('select-main').setAttribute('aria-pressed',String(!gpu));$('select-gpu').setAttribute('aria-pressed',String(gpu));$('main-state').textContent=stateName(d.main,s.running);$('gpu-state').textContent=stateName(d.gpu,s.running);$('main-ticks').textContent=nf(d.main.ticks)+' T';$('gpu-ticks').textContent=nf(d.gpu.ticks)+' T';$('gpu-clock').value=String(s.gpuPeriod);$('virtual-time').textContent=`${(d.time/20).toLocaleString('bs-BA',{maximumFractionDigits:2})} µs`;
    const q=d.bridge;$('fifo-fill').textContent=`${q.queue.length} / ${q.capacity}`;$('fifo-meter').style.setProperty('--fill',`${100*q.queue.length/q.capacity}%`);$('bridge-ack').textContent=`ACK ${hex(q.ack)}h`;$('bridge-detail').textContent=`FIFO: ${q.sent} poslano · ${q.received} primljeno · ${q.overflows} overflow · ${q.underflows} underflow`; $('video-writes').textContent=`${nf(d.videoWrites)} upisa`;renderMemory(videoMemory,d.video,gpu?b.address:null,0x8000);
    if(d.videoChanges!==lastChanges||!lastVideo||d.videoChanges===0&&d.time===0){const data=scanBitmap(d.video);ctx.putImageData(new ImageData(data,VIDEO_WIDTH,VIDEO_HEIGHT),0,0);lastChanges=d.videoChanges;lastVideo=d.video;}
    $('keyboard-status').textContent=`Tastatura: ${d.keyboard.queued} znakova čeka · ${d.keyboard.dropped} odbačeno. Guest program čita portove 20h/21h.`;
  }
}
worker.onmessage=({data})=>render(data);worker.onerror=()=>{$('status').textContent='WORKER GREŠKA';$('status').dataset.state='fault';$('explain').textContent='Web Worker se nije mogao pokrenuti. Otvori stranicu preko HTTP(S), ne direktno kao datoteku.';};
