import { Computer } from './core.mjs?v=0.6.0';
import { makeDemoROM } from './demo.mjs?v=0.6.0';
import { DualComputer } from './dual.mjs?v=0.6.0';
import { makeMainROM, makeGraphicsROM, makePilotROM, makeCubeROM, makeFighterROM, FIGHTER_RAM, fighterEdges } from './firmware.mjs?v=0.6.0';
let mode='dual', selected='main', customROM=null, gpuPeriod=2,program='wireframe',breakpoint=null,breakHit=null,inspect={kind:'RAM',offset:0};
let computer=new DualComputer(makeMainROM(),makeGraphicsROM());
let running=false,rate=12000000,credit=0,last=performance.now(),measured=0,measureAt=last,measureTicks=0,measureVirtual=0,measureFrames=0,realRatio=0,fps=0,frames=0,lastAck=0,frameVideo=null,frameStats=null;
const total=()=>mode==='dual'?computer.events:computer.cpu.ticks;
const virtual=()=>mode==='dual'?computer.time/20000000:computer.cpu.ticks/4000000;
const fastMode=()=>rate>=1000000&&breakpoint===null;
const done=()=>mode==='dual'?computer.halted||computer.fault:computer.cpu.halted||computer.cpu.fault;
function captureFrame(){if(mode!=='dual'||!['fighter','cube','pilot'].includes(program)||customROM)return;if(computer.bridge.ackWrites!==lastAck){lastAck=computer.bridge.ackWrites;if(computer.bridge.ack===0x5a||computer.bridge.ack===0x5b){frames++;frameVideo=computer.vram.bytes.slice(0,6144);if(program==='fighter'){const ram=computer.main.ram.bytes;frameStats={angle:ram[FIGHTER_RAM.angle-0x4000],wireframe:!!ram[FIGHTER_RAM.mode-0x4000],edges:ram[FIGHTER_RAM.edges-0x4000],total:fighterEdges.length};}}}}
function clearFrames(){frames=lastAck=measureFrames=0;frameVideo=frameStats=null;fps=realRatio=0;}
function inspected(){const c=mode==='dual'?computer[selected]:computer;const bytes=inspect.kind==='ROM'?c.rom.bytes:inspect.kind==='VRAM'&&mode==='dual'?computer.vram.bytes:c.ram.bytes;const base=inspect.kind==='ROM'?0:inspect.kind==='VRAM'&&mode==='dual'?0x8000:0x4000;const start=Math.max(0,Math.min(bytes.length-32,inspect.offset&~31));return {kind:inspect.kind,base,address:base+start,offset:start,length:bytes.length,bytes:bytes.slice(start,start+32)};}
function publish(){const s=computer.snapshot();postMessage({...(mode==='dual'?s[selected==='gpu'?'gpu':'main']:s),dual:mode==='dual'?s:null,mode,selected,running,rate,measured,realRatio,fps,frames,frameStats,frameVideo:running&&fastMode()?frameVideo:null,fast:running&&fastMode(),stopped:!!done(),fault:s.fault,custom:!!customROM,gpuPeriod,program,breakpoint,breakHit,inspection:inspected()});}
function stop(){running=false;credit=0;}
function rebuild(){stop();computer=mode==='dual'?new DualComputer(customROM??(program==='pilot'?makePilotROM():program==='cube'?makeCubeROM():program==='fighter'?makeFighterROM():makeMainROM()),makeGraphicsROM({quickClear:program==='fighter'&&!customROM}),{gpuPeriod}):new Computer(customROM??makeDemoROM());selected='main';measured=0;breakHit=null;inspect={kind:'RAM',offset:0};clearFrames();}
setInterval(()=>{
  const now=performance.now(),elapsed=Math.min(.25,(now-last)/1000);last=now;if(!running)return;
  const realTime=rate===12000000,fast=fastMode(),deadline=now+21,animated=mode==='dual'&&!customROM&&(program==='fighter'||program==='cube'||program==='pilot');
  const target=virtual()+Math.min(.1,elapsed);
  credit=Math.min(50000,credit+elapsed*rate);const count=Math.min(50000,Math.floor(credit));credit-=count;
  let i=0;
  for(;realTime?virtual()<target:i<count;i++){
    if((i&4095)===0&&performance.now()>=deadline)break;
    const ev=fast?computer.tickFast():computer.tick();if(animated&&computer.bridge.ackWrites!==lastAck)captureFrame();if(!ev||done()){stop();break;}
    if(!fast&&breakpoint!==null){const c=mode==='dual'?computer[selected]:computer;const e=mode==='dual'?ev.find(e=>e.id===selected)?.event:ev;if(e?.instructionDone&&c.cpu.reg.PC===breakpoint){breakHit=breakpoint;stop();break;}}
  }
  // Sample the final trace with actual regular T-state execution. Low-speed and
  // breakpoint modes retain every educational event. Fast mode leaves gaps in trace.
  if(fast&&i&&running){for(let j=0;j<64;j++){if(!computer.tick()||done()){stop();break;}captureFrame();}}
  const end=performance.now();if(end-measureAt>=250||!running){const seconds=Math.max(.001,(end-measureAt)/1000);measured=(total()-measureTicks)/seconds;realRatio=(virtual()-measureVirtual)/seconds;fps=(frames-measureFrames)/seconds;measureAt=end;measureTicks=total();measureVirtual=virtual();measureFrames=frames;}
  if(i||!running)publish();
},25);
onmessage=({data})=>{
  switch(data.type){
    case 'start':if(!done()){running=true;last=measureAt=performance.now();measureTicks=total();measureVirtual=virtual();measureFrames=frames;measured=realRatio=fps=0;breakHit=null;}break;
    case 'pause':stop();measured=realRatio=fps=0;break;
    case 'reset':stop();computer.reset();measured=0;breakHit=null;clearFrames();break;
    case 'speed':rate=Math.max(1,Math.min(12000000,Number(data.value)||1));credit=0;break;
    case 'mode':mode=data.value==='single'?'single':'dual';customROM=null;rebuild();break;
    case 'program':program=['pilot','cube','fighter'].includes(data.value)?data.value:'wireframe';customROM=null;rebuild();break;
    case 'select':selected=data.value==='gpu'&&mode==='dual'?'gpu':'main';break;
    case 'clock':gpuPeriod=[2,4,5,10].includes(data.value)?data.value:2;rebuild();break;
    case 'load':if(data.bytes instanceof Uint8Array&&data.bytes.length&&data.bytes.length<=0x4000){if(data.mode==='dual'||data.mode==='single')mode=data.mode;customROM=data.bytes;rebuild();}break;
    case 'factory':customROM=null;rebuild();break;
    case 'key':if(mode==='dual')computer.keyboard.key(data.value);break;
    case 'breakpoint':breakpoint=Number.isInteger(data.value)&&data.value>=0&&data.value<=0xffff?data.value:null;breakHit=null;break;
    case 'inspect':inspect={kind:['ROM','RAM','VRAM'].includes(data.kind)?data.kind:'RAM',offset:Math.max(0,Number(data.offset)||0)};if(mode==='single'&&inspect.kind==='VRAM')inspect.kind='RAM';break;
    case 'step':stop();measured=realRatio=fps=0;if(mode==='dual')computer.step(data.kind==='global'?'global':selected,data.kind);else if(data.kind==='cycle')computer.stepCycle();else if(data.kind==='instruction')computer.stepInstruction();else computer.tick();captureFrame();break;
  }publish();
};
publish();
