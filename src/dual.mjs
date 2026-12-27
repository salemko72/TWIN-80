import { AddressDecoder, Computer, RAM } from './core.mjs?v=0.5.0';

// Hardware-realizable two-unidirectional-latch interface: bounded byte FIFO
// main -> graphics, and a graphics -> main status latch. Status bits: bit0
// FIFO nonempty, bit1 FIFO not full. Ports are decoded by their low byte.
export class Bridge {
  constructor(capacity=16) { this.capacity=capacity;this.reset(); }
  reset(){this.queue=[];this.ack=0;this.sent=0;this.received=0;this.overflows=0;this.underflows=0;this.ackWrites=0;this.peak=0;}
  write(v){if(this.queue.length>=this.capacity){this.overflows++;return false;}this.queue.push(v&255);this.sent++;this.peak=Math.max(this.peak,this.queue.length);return true;}
  read(commit){if(!this.queue.length){if(commit)this.underflows++;return 0xff;}const v=this.queue[0];if(commit){this.queue.shift();this.received++;}return v;}
  status(){return (this.queue.length?1:0)|(this.queue.length<this.capacity?2:0);}
  acknowledge(v){this.ack=v&255;this.ackWrites++;return true;}
  snapshot(){return {capacity:this.capacity,queue:[...this.queue],ack:this.ack,sent:this.sent,received:this.received,overflows:this.overflows,underflows:this.underflows,ackWrites:this.ackWrites,peak:this.peak};}
  ports(side){return {BRIDGE_DATA:side==='main'?{write:(_,v)=>this.write(v)}:{read:(_,commit)=>this.read(commit)},BRIDGE_STATUS:{read:()=>this.status()},BRIDGE_ACK:side==='main'?{read:()=>this.ack}:{write:(_,v)=>this.acknowledge(v)}};}
}
export class Keyboard {
  constructor(){this.reset();}
  reset(){this.queue=[];this.dropped=0;}
  key(v){if(this.queue.length>=32){this.dropped++;return false;}this.queue.push(v&255);return true;}
  read(commit){const v=this.queue[0]??0;if(commit&&this.queue.length)this.queue.shift();return v;}
  ports(){return {KEY_DATA:{read:(_,commit)=>this.read(commit)},KEY_STATUS:{read:()=>this.queue.length?1:0}};}
}
export class VideoRAM extends RAM {
  constructor(){super(0x4000);this.writes=0;this.changed=0;}
  reset(){super.reset();this.writes=0;this.changed=0;}
  write(offset,value){this.writes++;if(this.bytes[offset]!==value)this.changed++;return super.write(offset,value);}
}
class DualDecoder extends AddressDecoder {
  constructor(side){super();this.side=side;}
  memory(address){if(this.side==='main')return super.memory(address);if(address<0x4000)return {name:'ROM',offset:address};if(address<(this.side==='direct'?0x5000:0x4800))return {name:'RAM',offset:address-0x4000};if(address>=0x8000&&address<0xc000)return {name:'VRAM',offset:address-0x8000};return {name:'UNMAPPED',offset:null};}
  io(address){const port=address&255;const name={0x10:'BRIDGE_DATA',0x11:'BRIDGE_STATUS',0x12:'BRIDGE_ACK',0x20:'KEY_DATA',0x21:'KEY_STATUS'}[port];if(name&&(port<0x20||this.side==='main'))return {name,offset:port};return super.io(address);}
}
export const VIDEO_WIDTH=256, VIDEO_HEIGHT=192, BITMAP_BYTES=6144;
// Pure scan-out: rendering reads bytes; it never draws anything into VRAM.
export function scanBitmap(bytes){const pixels=new Uint8ClampedArray(VIDEO_WIDTH*VIDEO_HEIGHT*4);for(let i=0;i<BITMAP_BYTES;i++){const b=bytes[i];for(let bit=0;bit<8;bit++){const p=(i*8+bit)*4,on=!!(b&(128>>bit));pixels[p]=on?156:8;pixels[p+1]=on?255:16;pixels[p+2]=on?178:12;pixels[p+3]=255;}}return pixels;}
// Matched rasterizer baseline: only one CPU, 4 KiB RAM, directly mapped VRAM.
// ACK port is a passive latch, no second processor or command FIFO.
export function createDirectComputer(rom){const vram=new VideoRAM();const c=new Computer(rom,{decoder:new DualDecoder('direct'),devices:{VRAM:vram},ports:{BRIDGE_ACK:{write:()=>true}}});return {computer:c,vram};}

// Integer 20 MHz reference grid. Main T-state every 5 units, graphics every 2.
// At simultaneous events the main bus is processed first (documented tie-break).
// Both boards execute real Z80 instructions; a selected-CPU step advances time
// and all the intervening cycles of the other CPU as well.
export class DualComputer {
  constructor(mainROM,gpuROM,{mainPeriod=5,gpuPeriod=2,capacity=16}={}){
    if(!Number.isInteger(mainPeriod)||mainPeriod<1||!Number.isInteger(gpuPeriod)||gpuPeriod<1)throw new RangeError('Clock periods must be positive integer grid units');
    this.period={main:mainPeriod,gpu:gpuPeriod};this.bridge=new Bridge(capacity);this.keyboard=new Keyboard();this.vram=new VideoRAM();
    this.main=new Computer(mainROM,{decoder:new DualDecoder('main'),ports:{...this.bridge.ports('main'),...this.keyboard.ports()}});
    this.gpu=new Computer(gpuROM,{ramSize:0x800,stackTop:0x47ff,decoder:new DualDecoder('gpu'),devices:{VRAM:this.vram},ports:this.bridge.ports('gpu')});
    this.reset();
  }
  reset(){this.bridge.reset();this.keyboard.reset();this.vram.reset();this.main.reset();this.gpu.reset();this.time=0;this.next={...this.period};this.events=0;this.trace=[];this.last=null;}
  get fault(){return this.main.cpu.fault?`CPU 1: ${this.main.cpu.fault}`:this.gpu.cpu.fault?`CPU 2: ${this.gpu.cpu.fault}`:null;}
  get halted(){return this.main.cpu.halted&&this.gpu.cpu.halted;}
  tick(){if(this.fault||this.halted)return null;const active=['main','gpu'].filter(id=>!this[id].cpu.halted);if(!active.length)return null;this.time=Math.min(...active.map(id=>this.next[id]));const emitted=[];
    for(const id of active){if(this.next[id]!==this.time)continue;const event=this[id].tick();this.next[id]+=this.period[id];if(event){const e={id,time:this.time,event};this.trace.push(e);if(this.trace.length>100)this.trace.shift();this.last=e;this.events++;emitted.push(e);}}
    return emitted;
  }
  // Same reference grid and tie-break as tick(), without trace allocation.
  // Use regular tick() for a fresh sampled pin/trace snapshot during playback.
  tickFast(){
    if(this.fault||this.halted)return false;
    const main=this.main.cpu.halted?Infinity:this.next.main,gpu=this.gpu.cpu.halted?Infinity:this.next.gpu;
    this.time=Math.min(main,gpu);
    if(main===this.time){this.main.tickFast();this.next.main+=this.period.main;this.events++;}
    if(gpu===this.time){this.gpu.tickFast();this.next.gpu+=this.period.gpu;this.events++;}
    return true;
  }
  step(id='main',kind='tick'){if(id==='global')return this.tick();if(!['main','gpu'].includes(id)||this[id].cpu.halted)return null;let events;do{events=this.tick();if(!events)return null;const e=events.find(e=>e.id===id)?.event;if(e&&(kind==='tick'||kind==='cycle'&&e.cycleDone||kind==='instruction'&&e.instructionDone))return e;}while(!this.fault&&!this.halted);return null;}
  snapshot({video=true}={}){return {main:this.main.snapshot(),gpu:this.gpu.snapshot(),bridge:this.bridge.snapshot(),keyboard:{queued:this.keyboard.queue.length,dropped:this.keyboard.dropped},video:video?this.vram.bytes.slice(0,BITMAP_BYTES):null,videoWrites:this.vram.writes,videoChanges:this.vram.changed,clock:{main:20000000/this.period.main,gpu:20000000/this.period.gpu,grid:20000000},time:this.time,events:this.events,halted:this.halted,fault:this.fault,last:this.last,trace:this.trace.slice(-12)};}
}
