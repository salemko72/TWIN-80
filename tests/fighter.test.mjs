import test from 'node:test';
import assert from 'node:assert/strict';
import {DualComputer} from '../src/dual.mjs';
import {makeFighterROM,makeGraphicsROM,makeMainROM,CMD,fighterVertices,fighterTrig,fighterFaces,fighterEdgeFaces,FIGHTER_ANGLES} from '../src/firmware.mjs';
function until(c,p,max=3500000,fast=false){let n=0;while(!p()&&!c.fault&&n++<max)fast?c.tickFast():c.tick();assert.equal(c.fault,null);assert.ok(p(),'timeout');}
function raster(bitmap,x,y,x1,y1){
  const dx=Math.abs(x1-x),dy=Math.abs(y1-y),sx=x1>=x?1:-1,sy=y1>=y?1:-1;
  const major=Math.max(dx,dy),minor=Math.min(dx,dy);let err=major>>1;
  for(let i=0;i<=major;i++){
    bitmap[y*32+(x>>3)]|=0x80>>(x&7);
    if(dx>=dy)x+=sx;else y+=sy;
    err-=minor;if(err<0){err+=major;if(dx>=dy)y+=sy;else x+=sx;}
  }
}
function checkFrame(c,i,all=false,previousSent=0){
  const s=fighterTrig[i],co=fighterTrig[(i+FIGHTER_ANGLES/4)%FIGHTER_ANGLES];
  const expected=fighterVertices.map(([x,y,z])=>[128+((x*co+z*s)>>1),96+8*y+((-x*s+z*co)>>2)]);
  const ram=c.main.ram.bytes;
  assert.equal(ram[0],i);assert.equal(ram[4],Number(all));
  assert.deepEqual([...ram.slice(16,16+2*expected.length)],expected.flat());
  const dots=fighterFaces.map(({normal:[nx,ny,nz]})=>32*(-nx*s+nz*co)-ny*(s*s+co*co));
  assert.ok(dots.every(n=>n>=-32768&&n<32768));
  const flags=dots.map(n=>Number(n>0));
  assert.deepEqual([...ram.slice(48,48+flags.length)],flags);
  const edges=fighterEdgeFaces.filter(e=>all||e.faces.some(f=>flags[f]));
  assert.equal(ram[5],edges.length);assert.equal(c.bridge.sent-previousSent,3+5*edges.length);
  assert.equal(c.bridge.sent,c.bridge.received);
  const bitmap=new Uint8Array(6144);
  for(const {vertices:[v,w]} of edges)raster(bitmap,...expected[v],...expected[w]);
  assert.deepEqual(c.vram.bytes.slice(0,6144),bitmap);
  return c.bridge.sent;
}
test('fighter hull is closed, planar and convex',()=>{
  assert.equal(fighterVertices.length-fighterEdgeFaces.length+fighterFaces.length,2);
  for(const {normal,vertices} of fighterFaces){
    const dot=v=>normal.reduce((n,x,i)=>n+x*v[i],0);
    const d=dot(fighterVertices[vertices[0]]);
    assert.ok(normal.some(n=>n!==0));
    for(let i=0;i<fighterVertices.length;i++)assert.equal(vertices.includes(i)?dot(fighterVertices[i])===d:dot(fighterVertices[i])<d,true);
  }
  for(const e of fighterEdgeFaces)assert.equal(e.faces.length,2);
});
test('hidden-line guest: every angle, exact projected vertices, face visibility, FIFO and bitmap; V and Q work',()=>{
  const c=new DualComputer(makeFighterROM(),makeGraphicsROM({quickClear:true}));
  let sent=0;
  for(let i=0;i<FIGHTER_ANGLES;i++){
    until(c,()=>c.bridge.ackWrites===i+1,3500000,true);
    assert.equal(c.bridge.ack,i%2?0x5a:0x5b);sent=checkFrame(c,i,false,sent);
  }
  c.keyboard.key(118);until(c,()=>c.bridge.ackWrites===65,3500000,true);sent=checkFrame(c,0,true,sent);
  c.keyboard.key(118);until(c,()=>c.bridge.ackWrites===66,3500000,true);checkFrame(c,1,false,sent);
  c.keyboard.key(113);until(c,()=>c.halted,3500000,true);assert.equal(c.bridge.overflows,0);assert.equal(c.bridge.underflows,0);assert.equal(c.bridge.ack,0xa5);
});
test('fast T-state engine matches detailed execution on fighter, including timing, RAM, VRAM and bridge',()=>{const a=new DualComputer(makeFighterROM(),makeGraphicsROM({quickClear:true})),b=new DualComputer(makeFighterROM(),makeGraphicsROM({quickClear:true}));until(a,()=>a.bridge.ack===0x5b);until(b,()=>b.bridge.ack===0x5b,3500000,true);for(const side of ['main','gpu']){assert.deepEqual(a[side].cpu.reg,b[side].cpu.reg);assert.deepEqual(a[side].ram.bytes,b[side].ram.bytes);assert.equal(a[side].cpu.ticks,b[side].cpu.ticks);assert.equal(a[side].cpu.instructions,b[side].cpu.instructions);}assert.equal(a.time,b.time);assert.equal(a.events,b.events);assert.deepEqual(a.vram.bytes,b.vram.bytes);assert.deepEqual(a.bridge.snapshot(),b.bridge.snapshot());assert.equal(a.vram.writes,b.vram.writes);for(let i=0;i<64;i++){a.tick();b.tick();}assert.deepEqual(a.snapshot(),b.snapshot());});


test('fast clear writes exactly visible VRAM, preserves reserved bytes and restores stack',()=>{const c=new DualComputer(makeMainROM([CMD.CLEAR,CMD.END]),makeGraphicsROM({quickClear:true}));c.vram.bytes.fill(0xff);until(c,()=>c.halted,500000,true);assert.equal(c.vram.writes,6144);assert.ok(c.vram.bytes.slice(0,6144).every(v=>v===0));assert.ok(c.vram.bytes.slice(6144).every(v=>v===255));assert.equal(c.gpu.cpu.reg.SP,0x47ff);assert.equal(c.bridge.overflows,0);});
