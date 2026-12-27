import { Computer } from './core.mjs?v=0.4.1';
import { makeDemoROM } from './demo.mjs?v=0.4.1';
import { DualComputer } from './dual.mjs?v=0.4.1';
import { makeMainROM, makeGraphicsROM, makePilotROM, makeCubeROM } from './firmware.mjs?v=0.4.1';
let mode='dual', selected='main', customROM=null, gpuPeriod=2,program='wireframe',breakpoint=null,breakHit=null,inspect={kind:'RAM',offset:0};
let computer=new DualComputer(makeMainROM(),makeGraphicsROM());
let running=false,rate=1000000,credit=0,last=performance.now(),measured=0,measureAt=last,measureTicks=0;
const total=()=>mode==='dual'?computer.events:computer.cpu.ticks;
const done=()=>mode==='dual'?computer.halted||computer.fault:computer.cpu.halted||computer.cpu.fault;
function inspected(){const c=mode==='dual'?computer[selected]:computer;const bytes=inspect.kind==='ROM'?c.rom.bytes:inspect.kind==='VRAM'&&mode==='dual'?computer.vram.bytes:c.ram.bytes;const base=inspect.kind==='ROM'?0:inspect.kind==='VRAM'&&mode==='dual'?0x8000:0x4000;const start=Math.max(0,Math.min(bytes.length-32,inspect.offset&~31));return {kind:inspect.kind,base,address:base+start,offset:start,length:bytes.length,bytes:bytes.slice(start,start+32)};}
function publish(){const s=computer.snapshot();postMessage({...(mode==='dual'?s[selected==='gpu'?'gpu':'main']:s),dual:mode==='dual'?s:null,mode,selected,running,rate,measured,stopped:!!done(),fault:mode==='dual'?s.fault:s.fault,custom:!!customROM,gpuPeriod,program,breakpoint,breakHit,inspection:inspected()});}
function stop(){running=false;credit=0;}
function rebuild(){stop();computer=mode==='dual'?new DualComputer(customROM??(program==='pilot'?makePilotROM():program==='cube'?makeCubeROM():makeMainROM()),makeGraphicsROM(),{gpuPeriod}):new Computer(customROM??makeDemoROM());selected='main';measured=0;breakHit=null;inspect={kind:'RAM',offset:0};}
setInterval(()=>{
  const now=performance.now(),elapsed=Math.min(.25,(now-last)/1000);last=now;if(!running)return;
  credit=Math.min(50000,credit+elapsed*rate);const count=Math.min(50000,Math.floor(credit));credit-=count;
  for(let i=0;i<count;i++){const ev=computer.tick();if(!ev||done()){stop();break;}if(breakpoint!==null){const c=mode==='dual'?computer[selected]:computer;const e=mode==='dual'?ev.find(e=>e.id===selected)?.event:ev;if(e?.instructionDone&&c.cpu.reg.PC===breakpoint){breakHit=breakpoint;stop();break;}}}
  if(now-measureAt>=250||!running){measured=(total()-measureTicks)/Math.max(.001,(now-measureAt)/1000);measureAt=now;measureTicks=total();}
  if(count||!running)publish();
},25);
onmessage=({data})=>{
  switch(data.type){
    case 'start':if(!done()){running=true;last=measureAt=performance.now();measureTicks=total();measured=0;breakHit=null;}break;
    case 'pause':stop();measured=0;break;
    case 'reset':stop();computer.reset();measured=0;breakHit=null;break;
    case 'speed':rate=Math.max(1,Math.min(12000000,Number(data.value)||1));credit=0;break;
    case 'mode':mode=data.value==='single'?'single':'dual';customROM=null;rebuild();break;
    case 'program':program=['pilot','cube'].includes(data.value)?data.value:'wireframe';customROM=null;rebuild();break;
    case 'select':selected=data.value==='gpu'&&mode==='dual'?'gpu':'main';break;
    case 'clock':gpuPeriod=[2,4,5,10].includes(data.value)?data.value:2;rebuild();break;
    case 'load':if(data.bytes instanceof Uint8Array&&data.bytes.length&&data.bytes.length<=0x4000){if(data.mode==='dual'||data.mode==='single')mode=data.mode;customROM=data.bytes;rebuild();}break;
    case 'factory':customROM=null;rebuild();break;
    case 'key':if(mode==='dual')computer.keyboard.key(data.value);break;
    case 'breakpoint':breakpoint=Number.isInteger(data.value)&&data.value>=0&&data.value<=0xffff?data.value:null;breakHit=null;break;
    case 'inspect':inspect={kind:['ROM','RAM','VRAM'].includes(data.kind)?data.kind:'RAM',offset:Math.max(0,Number(data.offset)||0)};if(mode==='single'&&inspect.kind==='VRAM')inspect.kind='RAM';break;
    case 'step':stop();measured=0;if(mode==='dual')computer.step(data.kind==='global'?'global':selected,data.kind);else if(data.kind==='cycle')computer.stepCycle();else if(data.kind==='instruction')computer.stepInstruction();else computer.tick();break;
  }publish();
};
publish();
