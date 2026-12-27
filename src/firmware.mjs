// Original, reproducible Z80 firmware. The assembler below only emits bytes
// and resolves labels. All polling, memory operations, coordinate math and
// rasterization execute on the virtual processors, not in the JavaScript host.
export class Assembler {
  constructor(){this.code=[];this.labels=new Map();this.fixups=[];}
  emit(...bytes){for(const b of bytes){if(!Number.isInteger(b)||b<0||b>255)throw new RangeError(`Invalid byte ${b}`);this.code.push(b);}return this;}
  label(name){if(this.labels.has(name))throw new Error(`Duplicate label ${name}`);this.labels.set(name,this.code.length);return this;}
  word(n){return this.emit(n&255,n>>8&255);}
  addr(op,target){this.emit(op);if(typeof target==='number')return this.word(target);this.fixups.push({at:this.code.length,target,relative:false});return this.emit(0,0);}
  rel(op,target){this.emit(op);this.fixups.push({at:this.code.length,target,relative:true});return this.emit(0);}
  jp(name,op=0xc3){return this.addr(op,name);}
  call(name){return this.addr(0xcd,name);}
  ldA(addr){return this.addr(0x3a,addr);}
  stA(addr){return this.addr(0x32,addr);}
  finish(){const bytes=Uint8Array.from(this.code);for(const f of this.fixups){const a=this.labels.get(f.target);if(a==null)throw new Error(`Unknown label ${f.target}`);if(f.relative){const d=a-f.at-1;if(d<-128||d>127)throw new RangeError(`Relative branch out of range: ${f.target}`);bytes[f.at]=d&255;}else{bytes[f.at]=a&255;bytes[f.at+1]=a>>8;}}return bytes;}
}
export const CMD={CLEAR:1,PIXEL:2,LINE:3,SYNC:5,END:255};
export const ACK={DONE:0xa5,UNKNOWN:0xe1,BOUNDS:0xe2};
// Original geometric wireframe data; coordinates are protocol parameters,
// not a host-side raster. The GPU firmware computes every raster pixel.
export const sceneCommands=Object.freeze([
  CMD.CLEAR,
  CMD.LINE,20,20,235,20, CMD.LINE,235,20,235,171, CMD.LINE,235,171,20,171, CMD.LINE,20,171,20,20,
  CMD.LINE,72,63,158,63, CMD.LINE,158,63,158,141, CMD.LINE,158,141,72,141, CMD.LINE,72,141,72,63,
  CMD.LINE,103,41,189,41, CMD.LINE,189,41,189,119, CMD.LINE,189,119,103,119, CMD.LINE,103,119,103,41,
  CMD.LINE,72,63,103,41, CMD.LINE,158,63,189,41, CMD.LINE,158,141,189,119, CMD.LINE,72,141,103,119,
  CMD.LINE,122,91,134,91, CMD.LINE,128,85,128,97,
  CMD.PIXEL,29,28, CMD.PIXEL,219,40, CMD.PIXEL,46,155, CMD.PIXEL,205,155,
  CMD.END
]);
// Optional program emits the same command stream to a configurable midpoint
// and then waits for real acknowledgement from the graphics CPU.
// Independent main CPU workload used by the benchmark: populate 1 KiB RAM
// with a deterministic modular sequence. Both baseline and dual execute this
// exact guest routine, not a host-side delay or artificial idle cycle count.
function emitWork(a){a.addr(0x21,0x4100).addr(0x01,1024).emit(0x16,0).label('workloop').emit(0x7a,0xc6,17,0x57,0x77,0x23,0x0b,0x78,0xb1).rel(0x20,'workloop');}
export function makeMainROM(commands=sceneCommands,{parallelWork=false}={}){
  if(commands.length>255||commands.at(-1)!==CMD.END)throw new RangeError('Expected <=255 bytes ending with END');
  const a=new Assembler();const message=[...new TextEncoder().encode('TWIN-80\nCPU 1: BOOT\nGPU COMMAND STREAM\n')];
  const done=[...new TextEncoder().encode('CPU 2: COMPLETE\n')];
  a.addr(0x21,'banner').emit(0x06,message.length).label('print').emit(0x7e,0xd3,0,0x23).rel(0x10,'print');
  if(parallelWork){if(commands[0]!==CMD.CLEAR)throw new Error('Parallel benchmark requires CLEAR first');a.emit(0x3e,CMD.CLEAR).call('send');emitWork(a);}
  const tail=parallelWork?commands.slice(1):commands;
  a.addr(0x21,'commands').emit(0x06,tail.length).label('sendloop').emit(0x7e).call('send').emit(0x23).rel(0x10,'sendloop');
  a.label('waitack').emit(0xdb,0x12,0xfe,ACK.DONE).rel(0x20,'waitack');
  a.addr(0x21,'done').emit(0x06,done.length).label('printdone').emit(0x7e,0xd3,0,0x23).rel(0x10,'printdone').emit(0x76);
  a.label('send').emit(0xf5).label('waitspace').emit(0xdb,0x11,0xe6,2).rel(0x28,'waitspace').emit(0xf1,0xd3,0x10,0xc9);
  a.label('banner').emit(...message).label('done').emit(...done).label('commands').emit(...tail);return a.finish();
}

export function makeGraphicsROM({directCommands=null,localWork=false,quickClear=false}={}){
  const a=new Assembler();const X0=0x4000,Y0=0x4001,X1=0x4002,Y1=0x4003,DX=0x4004,DY=0x4005,SX=0x4006,SY=0x4007,ERR=0x4008,COUNT=0x4009;
  if(localWork){if(!directCommands)throw new Error('Local work needs direct command stream');emitWork(a);}
  if(directCommands)a.addr(0x21,'direct_commands').addr(0x22,0x4010);
  // Main dispatcher: receive one opcode, then the command's argument bytes.
  a.label('dispatch').call('recv').emit(0xfe,CMD.CLEAR).jp('clear',0xca).emit(0xfe,CMD.PIXEL).jp('point',0xca).emit(0xfe,CMD.LINE).jp('line',0xca).emit(0xfe,CMD.SYNC).jp('sync',0xca).emit(0xfe,CMD.END).jp('end',0xca);
  a.emit(0x3e,ACK.UNKNOWN,0xd3,0x12,0x76);
  a.label('recv');if(directCommands)a.addr(0x2a,0x4010).emit(0x7e,0x23).addr(0x22,0x4010).emit(0xc9);else a.emit(0xdb,0x11,0xe6,1).rel(0x28,'recv').emit(0xdb,0x10,0xc9);
  // CLEAR writes all 6144 visible bytes (not merely a host canvas reset).
  a.label('clear');
  if(quickClear){
    // Real Z80 optimization: save stack, disable interrupts, use 24 PUSH HL
    // writes per loop. 128 loops x 48 bytes = exactly 6144 bytes. Restore SP.
    a.emit(0xf3,0xed,0x73).word(0x4012).addr(0x31,0x9800).addr(0x21,0).emit(0x06,128).label('clearloop');
    for(let i=0;i<24;i++)a.emit(0xe5);
    a.rel(0x10,'clearloop').emit(0xed,0x7b).word(0x4012).jp('dispatch');
  }else a.addr(0x21,0x8000).addr(0x01,6144).label('clearloop').emit(0x36,0,0x23,0x0b,0x78,0xb1).rel(0x20,'clearloop').jp('dispatch');
  a.label('point').call('recv').stA(X0).call('recv').stA(Y0).call('pixel').jp('dispatch');
  a.label('line').call('recv').stA(X0).call('recv').stA(Y0).call('recv').stA(X1).call('recv').stA(Y1);
  // Endpoints with out-of-range y reject the command without touching VRAM.
  a.ldA(Y0).emit(0xfe,192).jp('bounds',0xd2).ldA(Y1).emit(0xfe,192).jp('bounds',0xd2);
  // dx = abs(x1 - x0), sx = +/-1; same for y.
  const delta=(end,start,delta,step,name)=>{a.ldA(end).emit(0x47).ldA(start).emit(0x4f,0x78,0x91).rel(0x30,name+'pos').emit(0x2f,0x3c).stA(delta).emit(0x3e,255).stA(step).rel(0x18,name+'done').label(name+'pos').stA(delta).emit(0x3e,1).stA(step).label(name+'done');};
  delta(X1,X0,DX,SX,'dx');delta(Y1,Y0,DY,SY,'dy');
  a.ldA(DY).emit(0x47).ldA(DX).emit(0xb8).jp('ymajor',0xda);
  // Integer Bresenham-style error accumulator: one major-axis increment per
  // raster step, a minor-axis increment only after the subtract underflows.
  const move=(coord,step)=>a.ldA(step).emit(0x47).ldA(coord).emit(0x80).stA(coord);
  const lineLoop=(label,major,minor,c1,s1,c2,s2)=>{
    a.label(label).ldA(major).stA(COUNT).emit(0xb7,0x1f).stA(ERR);
    a.label(label+'loop').call('pixel').ldA(COUNT).emit(0xb7).jp('dispatch',0xca).emit(0x3d).stA(COUNT);
    move(c1,s1);a.ldA(minor).emit(0x47).ldA(ERR).emit(0x90).rel(0x30,label+'store');
    a.emit(0x47).ldA(major).emit(0x80).stA(ERR);move(c2,s2);a.jp(label+'loop');
    a.label(label+'store').stA(ERR).jp(label+'loop');
  };
  lineLoop('xmajor',DX,DY,X0,SX,Y0,SY);lineLoop('ymajor',DY,DX,Y0,SY,X0,SX);
  // Pixel address: 0x8000 + y*32 + x/8. Bit 7 is leftmost pixel.
  a.label('pixel').ldA(Y0).emit(0xfe,192,0xd0,0x6f,0x26,0,0x29,0x29,0x29,0x29,0x29);
  a.ldA(X0).emit(0x0f,0x0f,0x0f,0xe6,31,0x5f,0x16,0,0x19).addr(0x11,0x8000).emit(0x19);
  a.ldA(X0).emit(0xe6,7,0x47,0x3e,0x80).rel(0x28,'maskdone').label('maskloop').emit(0x0f).rel(0x10,'maskloop').label('maskdone').emit(0xb6,0x77,0xc9);
  a.label('bounds').emit(0x3e,ACK.BOUNDS,0xd3,0x12).jp('dispatch');
  a.label('sync').call('recv').emit(0xd3,0x12).jp('dispatch');
  a.label('end').emit(0x3e,ACK.DONE,0xd3,0x12,0x76);
  if(directCommands)a.label('direct_commands').emit(...directCommands);
  return a.finish();
}

// Pilot Lab: original interactive wireframe demonstration. CPU 1 computes
// absolute line endpoints from its stored position and orientation, polls
// the actual keyboard and sends drawing commands; CPU 2 rasterizes them.
export function makePilotROM(){
  const a=new Assembler(),X=0x4000,Y=0x4001,DIR=0x4002,TOKEN=0x4003;
  const msg=[...new TextEncoder().encode('TWIN-80 / PILOT LAB\nW A S D: MOVE\nR: ROTATE   Q: QUIT\n')];
  a.addr(0x21,'msg').emit(0x06,msg.length).label('print').emit(0x7e,0xd3,0,0x23).rel(0x10,'print');
  a.emit(0x3e,128).stA(X).emit(0x3e,96).stA(Y).emit(0xaf).stA(DIR).emit(0x3e,0x5a).stA(TOKEN);
  a.label('frame').call('draw');
  a.label('keyloop').emit(0xdb,0x21,0xe6,1).rel(0x28,'keyloop').emit(0xdb,0x20,0xe6,0xdf);
  for(const [code,label] of [['W','up'],['D','right'],['S','down'],['A','left'],['R','rotate'],['Q','quit']])a.emit(0xfe,code.charCodeAt(0)).jp(label,0xca);
  a.jp('keyloop');
  // Clamp coordinates to the screen by refusing a step that crosses the margin.
  const movement=(label,addr,limit,positive,orientation)=>{a.label(label).ldA(addr).emit(0xfe,limit).jp('keyloop',positive?0xd2:0xda).emit(positive?0xc6:0xd6,8).stA(addr).emit(0x3e,orientation).stA(DIR).jp('frame');};
  movement('up',Y,28,false,0);movement('right',X,228,true,1);movement('down',Y,164,true,2);movement('left',X,28,false,3);
  a.label('rotate').ldA(DIR).emit(0x3c,0xe6,3).stA(DIR).jp('frame');
  a.label('quit').emit(0x3e,CMD.END).call('send').label('waitdone').emit(0xdb,0x12,0xfe,ACK.DONE).rel(0x20,'waitdone').emit(0x76);
  a.label('draw').emit(0x3e,CMD.CLEAR).call('send');
  // Orientation selects four signed vertex-offset line records. Guest ADD
  // instructions position the records using the current x/y coordinates.
  a.ldA(DIR).emit(0x07,0x07,0x07,0x07,0x5f,0x16,0).addr(0x21,'shape').emit(0x19,0x06,4);
  a.label('edge').emit(0x3e,CMD.LINE).call('send');
  for(const addr of [X,Y,X,Y])a.ldA(addr).emit(0x4f,0x7e,0x81).call('send').emit(0x23);
  a.rel(0x10,'edge');
  // Sync token alternates; ACK equality means this frame's writes finished.
  a.emit(0x3e,CMD.SYNC).call('send').ldA(TOKEN).emit(0xee,1).stA(TOKEN).emit(0x47).call('send').label('waitframe').emit(0xdb,0x12,0xb8).rel(0x20,'waitframe').emit(0xc9);
  a.label('send').emit(0xf5).label('waitspace').emit(0xdb,0x11,0xe6,2).rel(0x28,'waitspace').emit(0xf1,0xd3,0x10,0xc9);
  a.label('msg').emit(...msg);
  const shape=[[0,-14,-13,12],[-13,12,0,6],[0,6,13,12],[13,12,0,-14]];
  a.label('shape');for(let orientation=0;orientation<4;orientation++)for(const edge of shape){const rot=(x,y)=>orientation===0?[x,y]:orientation===1?[-y,x]:orientation===2?[-x,-y]:[y,-x];a.emit(...[...rot(edge[0],edge[1]),...rot(edge[2],edge[3])].map(n=>n&255));}
  return a.finish();
}

// Rotating 3D cube: the eight vertices have coordinates ±32. CPU 1 uses a
// 16-step sine/cosine lookup table and signed byte arithmetic to rotate around
// Y and orthographically project x' and y + z'/4. It then emits 12 edge
// commands. CPU 2 computes all visible line pixels in its independent VRAM.
// The table is a tiny mathematical lookup constant, not precomputed frames.
export function makeCubeROM(){
  const a=new Assembler(),ANGLE=0x4000,SIN=0x4001,COS=0x4002,TOKEN=0x4003,VERTICES=0x4010;
  const msg=[...new TextEncoder().encode('TWIN-80 / 3D CUBE\n16-STEP FIXED POINT ROTATION\nQ: QUIT\n')];
  a.addr(0x21,'msg').emit(0x06,msg.length).label('print').emit(0x7e,0xd3,0,0x23).rel(0x10,'print');
  a.emit(0xaf).stA(ANGLE).emit(0x3e,0x5a).stA(TOKEN);
  a.label('frame').ldA(ANGLE).emit(0x87,0x5f,0x16,0).addr(0x21,'trig').emit(0x19,0x7e).stA(SIN).emit(0x23,0x7e).stA(COS);
  a.addr(0x21,VERTICES).emit(0x06,8,0x16,0);
  a.label('vertex');
  // x' = signX*32cos(theta) + signZ*32sin(theta).
  a.ldA(COS).emit(0xcb,0x42).rel(0x20,'xp').emit(0xed,0x44).label('xp').emit(0x5f);
  a.ldA(SIN).emit(0xcb,0x4a).rel(0x20,'zp').emit(0xed,0x44).label('zp').emit(0x83,0xc6,128,0x77,0x23);
  // z' = -signX*32sin(theta) + signZ*32cos(theta), then signed /4.
  a.ldA(SIN).emit(0xcb,0x42).rel(0x28,'zsin').emit(0xed,0x44).label('zsin').emit(0x5f);
  a.ldA(COS).emit(0xcb,0x4a).rel(0x20,'zcos').emit(0xed,0x44).label('zcos').emit(0x83,0xcb,0x2f,0xcb,0x2f,0x5f);
  a.emit(0x3e,96,0xcb,0x52).rel(0x20,'yplus').emit(0xd6,32).rel(0x18,'yst').label('yplus').emit(0xc6,32).label('yst').emit(0x83,0x77,0x23,0x14).rel(0x10,'vertex');
  a.emit(0x3e,CMD.CLEAR).call('send').addr(0x21,'edges').emit(0x06,12);
  a.label('edge').emit(0x3e,CMD.LINE).call('send');
  for(let endpoint=0;endpoint<2;endpoint++)a.emit(0x7e,0x23,0x87,0x5f,0x16,0,0xe5).addr(0x21,VERTICES).emit(0x19,0x7e).call('send').emit(0x23,0x7e).call('send').emit(0xe1);
  a.rel(0x10,'edge');
  a.emit(0x3e,CMD.SYNC).call('send').ldA(TOKEN).emit(0xee,1).stA(TOKEN).emit(0x47).call('send').label('wait').emit(0xdb,0x12,0xb8).rel(0x20,'wait');
  // Keyboard poll at frame boundary; Q ends the program cleanly.
  a.emit(0xdb,0x21,0xe6,1).rel(0x28,'advance').emit(0xdb,0x20,0xe6,0xdf,0xfe,81).rel(0x28,'quit');
  a.label('advance').ldA(ANGLE).emit(0x3c,0xe6,15).stA(ANGLE).jp('frame');
  a.label('quit').emit(0x3e,CMD.END).call('send').label('done').emit(0xdb,0x12,0xfe,ACK.DONE).rel(0x20,'done').emit(0x76);
  a.label('send').emit(0xf5).label('space').emit(0xdb,0x11,0xe6,2).rel(0x28,'space').emit(0xf1,0xd3,0x10,0xc9);
  a.label('msg').emit(...msg);
  const sine=[0,12,23,30,32,30,23,12,0,-12,-23,-30,-32,-30,-23,-12];a.label('trig');for(let i=0;i<16;i++)a.emit(sine[i]&255,sine[(i+4)%16]&255);
  a.label('edges').emit(0,1,0,2,1,3,2,3,4,5,4,6,5,7,6,7,0,4,1,5,2,6,3,7);
  return a.finish();
}

// Original Peregrine, closed convex hull of the previous 12 model points.
// Nine hull vertices, thirteen planar faces and twenty true physical edges.
// Internal/non-surface points and coplanar diagonals are not display edges.
export const fighterVertices=Object.freeze([[0,0,6],[-6,-1,-2],[6,-1,-2],[-2,0,-4],[2,0,-4],[0,3,1],[0,-3,-1],[-3,3,-4],[3,3,-4]].map(Object.freeze));
export const fighterFaces=Object.freeze([
  [[-29,30,18],[0,1,5]], [[-17,-42,18],[0,1,6]],
  [[29,30,18],[0,2,5]], [[17,-42,18],[0,2,6]],
  [[-3,-16,-14],[1,3,6]], [[-6,-2,-13],[1,3,7]],
  [[-20,21,12],[1,5,7]], [[3,-16,-14],[2,4,6]],
  [[6,-2,-13],[2,4,8]], [[20,21,12],[2,5,8]],
  [[0,-1,-1],[3,4,6]], [[0,0,-1],[3,4,7,8]], [[0,1,0],[5,7,8]]
].map(([normal,vertices])=>Object.freeze({normal:Object.freeze(normal),vertices:Object.freeze(vertices)})));
// Static topology only (no angle-dependent masks or precomputed frames).
const hullEdges=[];
for(let i=0;i<fighterVertices.length;i++)for(let j=i+1;j<fighterVertices.length;j++){
  const faces=fighterFaces.flatMap((f,n)=>f.vertices.includes(i)&&f.vertices.includes(j)?[n]:[]);
  if(faces.length===2)hullEdges.push(Object.freeze({vertices:Object.freeze([i,j]),faces:Object.freeze(faces)}));
}
export const fighterEdgeFaces=Object.freeze(hullEdges);
export const fighterEdges=Object.freeze(hullEdges.map(e=>e.vertices));
export const FIGHTER_ANGLES=64;
export const fighterTrig=Object.freeze(Array.from({length:FIGHTER_ANGLES},(_,i)=>Math.round(16*Math.sin(i*2*Math.PI/FIGHTER_ANGLES))));
export const FIGHTER_RAM=Object.freeze({angle:0x4000,mode:0x4004,edges:0x4005,vertices:0x4010,faces:0x4030});
export function makeFighterROM({wireframe=false}={}){
  const a=new Assembler(),ANGLE=FIGHTER_RAM.angle,SIN=0x4001,COS=0x4002,TOKEN=0x4003,MODE=FIGHTER_RAM.mode,EDGES=FIGHTER_RAM.edges,TRIG_SQUARED=0x4006,VERTICES=FIGHTER_RAM.vertices,FACES=FIGHTER_RAM.faces;
  const msg=[...new TextEncoder().encode('TWIN-80 / PEREGRINE\n64-STEP HIDDEN-LINE 3D\nV: TOGGLE VIEW   Q: QUIT\n')];
  a.addr(0x21,'msg').emit(0x06,msg.length).label('print').emit(0x7e,0xd3,0,0x23).rel(0x10,'print');
  a.emit(0xaf).stA(ANGLE).emit(0x3e,wireframe?1:0).stA(MODE).emit(0x3e,0x5a).stA(TOKEN);
  // Table: signed Q4 sine, cosine, and their squared length as a mathematical
  // constant. The latter corrects for imperfect length after quantization.
  a.label('frame').ldA(ANGLE).emit(0x87,0x87,0x5f,0x16,0).addr(0x21,'trig').emit(0x19,0x7e).stA(SIN).emit(0x23,0x7e).stA(COS).emit(0x23,0x7e).stA(TRIG_SQUARED).emit(0x23,0x7e).stA(TRIG_SQUARED+1);
  // Actual per-vertex fixed-point rotation and projection on CPU 1.
  function mul(addr,k){if(k===0){a.emit(0xaf);return;}a.ldA(addr);if(Math.abs(k)>1){a.emit(0x47);for(let i=1;i<Math.abs(k);i++)a.emit(0x80);}if(k<0)a.emit(0xed,0x44);}
  function sum(addr1,k1,addr2,k2){mul(addr1,k1);a.emit(0x4f);mul(addr2,k2);a.emit(0x81);}
  for(let i=0;i<fighterVertices.length;i++){
    const [x,y,z]=fighterVertices[i];
    sum(COS,x,SIN,z);a.emit(0xcb,0x2f,0xc6,128).stA(VERTICES+2*i);
    sum(SIN,-x,COS,z);a.emit(0xcb,0x2f,0xcb,0x2f,0xc6,96+8*y).stA(VERTICES+2*i+1);
  }
  // Signed 16-bit constant multiplication, emitted as shifts and adds.
  // HL = HL*k. For negative k, compute -(positive product) exactly.
  function mulHL(k){
    if(!k){a.addr(0x21,0);return;}
    const bits=Math.abs(k).toString(2);
    a.emit(0x54,0x5d); // LD D,H / LD E,L
    for(const bit of bits.slice(1)){a.emit(0x29);if(bit==='1')a.emit(0x19);}
    if(k<0)a.emit(0xeb).addr(0x21,0).emit(0xb7,0xed,0x52); // OR A; SBC HL,DE
  }
  function mulByte(addr,k){a.ldA(addr).emit(0x6f,0x87,0x9f,0x67);mulHL(k);} // signed A -> HL
  // Orthographic projection x'= (x*c+z*s)/2, y'=8*y+(-x*s+z*c)/4.
  // Its exact unrounded viewing vector is (-32*s, -(s*s+c*c), 32*c).
  // For each outward normal n compute the signed dot product n·view. All
  // coefficients stay static; Z80 evaluates visibility anew for every frame.
  // Positive=front, zero=tangent, negative=back. Dot products fit signed 16-bit.
  for(let f=0;f<fighterFaces.length;f++){
    const [nx,ny,nz]=fighterFaces[f].normal;
    mulByte(SIN,-nx);a.emit(0xe5);mulByte(COS,nz);a.emit(0xd1,0x19);
    a.emit(0x29,0x29,0x29,0x29,0x29,0xe5);a.addr(0x2a,TRIG_SQUARED);mulHL(-ny);a.emit(0xd1,0x19);
    a.emit(0xcb,0x7c).rel(0x20,'back'+f).emit(0x7c,0xb5).rel(0x28,'back'+f).emit(0x3e,1).rel(0x18,'face'+f).label('back'+f).emit(0xaf).label('face'+f).stA(FACES+f);
  }
  a.emit(0xaf).stA(EDGES).emit(0x3e,CMD.CLEAR).call('send');
  // For a closed convex body a true edge is visible iff at least one of its
  // adjacent faces is front-facing. The other mode intentionally draws all.
  for(let i=0;i<fighterEdgeFaces.length;i++){
    const {vertices:[v0,v1],faces:[f0,f1]}=fighterEdgeFaces[i];
    a.ldA(MODE).emit(0xb7).rel(0x20,'draw'+i);
    a.ldA(FACES+f0).emit(0x47).ldA(FACES+f1).emit(0xb0).rel(0x28,'skip'+i);
    a.label('draw'+i).emit(0x3e,CMD.LINE).call('send');
    for(const v of [v0,v1])for(const offset of [0,1])a.ldA(VERTICES+2*v+offset).call('send');
    a.ldA(EDGES).emit(0x3c).stA(EDGES).label('skip'+i);
  }
  a.emit(0x3e,CMD.SYNC).call('send').ldA(TOKEN).emit(0xee,1).stA(TOKEN).emit(0x47).call('send').label('wait').emit(0xdb,0x12,0xb8).rel(0x20,'wait');
  // Toggle V in guest RAM at a frame boundary, Q stops both CPUs cleanly.
  a.emit(0xdb,0x21,0xe6,1).rel(0x28,'advance').emit(0xdb,0x20,0xe6,0xdf,0xfe,81).rel(0x28,'quit').emit(0xfe,86).rel(0x20,'advance');
  a.ldA(MODE).emit(0xee,1).stA(MODE);
  a.label('advance').ldA(ANGLE).emit(0x3c,0xe6,FIGHTER_ANGLES-1).stA(ANGLE).jp('frame');
  a.label('quit').emit(0x3e,CMD.END).call('send').label('done').emit(0xdb,0x12,0xfe,ACK.DONE).rel(0x20,'done').emit(0x76);
  a.label('send').emit(0xf5).label('space').emit(0xdb,0x11,0xe6,2).rel(0x28,'space').emit(0xf1,0xd3,0x10,0xc9);
  a.label('msg').emit(...msg).label('trig');for(let i=0;i<FIGHTER_ANGLES;i++){const s=fighterTrig[i],c=fighterTrig[(i+FIGHTER_ANGLES/4)%FIGHTER_ANGLES];a.emit(s&255,c&255).word(s*s+c*c);}
  return a.finish();
}
