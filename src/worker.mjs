import { Computer } from './core.mjs';
import { makeDemoROM } from './demo.mjs';
import { DualComputer } from './dual.mjs';
import { makeMainROM, makeGraphicsROM } from './firmware.mjs';
let mode='dual', selected='main', customROM=null, gpuPeriod=2;
let computer=new DualComputer(makeMainROM(),makeGraphicsROM());
let running=false,rate=1000000,credit=0,last=performance.now(),measured=0,measureAt=last,measureTicks=0;
const total=()=>mode==='dual'?computer.events:computer.cpu.ticks;
const done=()=>mode==='dual'?computer.halted||computer.fault:computer.cpu.halted||computer.cpu.fault;
function publish(){const s=computer.snapshot();postMessage({...(mode==='dual'?s[selected==='gpu'?'gpu':'main']:s),dual:mode==='dual'?s:null,mode,selected,running,rate,measured,stopped:!!done(),fault:mode==='dual'?s.fault:s.fault,custom:!!customROM,gpuPeriod});}
function stop(){running=false;credit=0;}
function rebuild(){stop();computer=mode==='dual'?new DualComputer(customROM??makeMainROM(),makeGraphicsROM(),{gpuPeriod}):new Computer(customROM??makeDemoROM());selected='main';measured=0;}
setInterval(()=>{
  const now=performance.now(),elapsed=Math.min(.25,(now-last)/1000);last=now;if(!running)return;
  credit=Math.min(50000,credit+elapsed*rate);const count=Math.min(50000,Math.floor(credit));credit-=count;
  for(let i=0;i<count;i++){if(!computer.tick()||done()){stop();break;}}
  if(now-measureAt>=250||!running){measured=(total()-measureTicks)/Math.max(.001,(now-measureAt)/1000);measureAt=now;measureTicks=total();}
  if(count||!running)publish();
},25);
onmessage=({data})=>{
  switch(data.type){
    case 'start':if(!done()){running=true;last=measureAt=performance.now();measureTicks=total();measured=0;}break;
    case 'pause':stop();measured=0;break;
    case 'reset':stop();computer.reset();measured=0;break;
    case 'speed':rate=Math.max(1,Math.min(12000000,Number(data.value)||1));credit=0;break;
    case 'mode':mode=data.value==='single'?'single':'dual';customROM=null;rebuild();break;
    case 'select':selected=data.value==='gpu'&&mode==='dual'?'gpu':'main';break;
    case 'clock':gpuPeriod=[2,4,5,10].includes(data.value)?data.value:2;rebuild();break;
    case 'load':if(data.bytes instanceof Uint8Array&&data.bytes.length&&data.bytes.length<=0x4000){customROM=data.bytes;rebuild();}break;
    case 'factory':customROM=null;rebuild();break;
    case 'key':if(mode==='dual')computer.keyboard.key(data.value);break;
    case 'step':stop();measured=0;if(mode==='dual')computer.step(data.kind==='global'?'global':selected,data.kind);else if(data.kind==='cycle')computer.stepCycle();else if(data.kind==='instruction')computer.stepInstruction();else computer.tick();break;
  }publish();
};
publish();
