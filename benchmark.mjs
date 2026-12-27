import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { DualComputer,createDirectComputer } from './src/dual.mjs';
import { makeMainROM,makeGraphicsROM,sceneCommands } from './src/firmware.mjs';
function hash(b){return createHash('sha256').update(b).digest('hex');}
const limit=5_000_000;
const rows=[];
{
  const c=createDirectComputer(makeGraphicsROM({directCommands:sceneCommands}));const t=performance.now();let steps=0;while(!c.computer.cpu.halted&&!c.computer.cpu.fault&&steps++<limit)c.computer.tick();if(!c.computer.cpu.halted||c.computer.cpu.fault)throw new Error('direct failed');rows.push({profile:'single CPU direct VRAM',mainMHz:4,gpuMHz:0,mainT:c.computer.cpu.ticks,gpuT:0,virtualMs:c.computer.cpu.ticks/4000,hostMs:Math.round(performance.now()-t),writes:c.vram.writes,commands:sceneCommands.length,fifoBytes:0,hash:hash(c.vram.bytes),ram:4096,vram:16384});
}
for(const gpuPeriod of [5,2]){const c=new DualComputer(makeMainROM(),makeGraphicsROM(),{gpuPeriod});const t=performance.now();let steps=0;while(!c.halted&&!c.fault&&steps++<limit)c.tick();if(!c.halted||c.fault)throw new Error('dual failed');rows.push({profile:'dual CPU FIFO',mainMHz:4,gpuMHz:20/gpuPeriod,mainT:c.main.cpu.ticks,gpuT:c.gpu.cpu.ticks,virtualMs:c.time/20000,hostMs:Math.round(performance.now()-t),writes:c.vram.writes,commands:sceneCommands.length,fifoBytes:c.bridge.sent,hash:hash(c.vram.bytes),ram:6144,vram:16384,overflows:c.bridge.overflows,underflows:c.bridge.underflows});}
if(rows.some(row=>row.hash!==rows[0].hash))throw new Error('bitmap mismatch');for(const row of rows)row.relative=rows[0].virtualMs/row.virtualMs;console.log(JSON.stringify(rows,null,2));
// Independent workload: CPU 1 writes 1024 actual RAM bytes while CPU 2 clears
// VRAM; direct baseline performs the same RAM routine before drawing.
const overlap=[];
{
  const d=createDirectComputer(makeGraphicsROM({directCommands:sceneCommands,localWork:true}));let i=0;while(!d.computer.cpu.halted&&!d.computer.cpu.fault&&i++<limit)d.computer.tick();if(!d.computer.cpu.halted||d.computer.cpu.fault)throw new Error('direct overlap failed');overlap.push({profile:'single direct + work',mainMHz:4,gpuMHz:0,mainT:d.computer.cpu.ticks,gpuT:0,virtualMs:d.computer.cpu.ticks/4000,videoHash:hash(d.vram.bytes),workHash:hash(d.computer.ram.bytes.slice(0x100,0x500))});
}
for(const gpuPeriod of [5,2]){const c=new DualComputer(makeMainROM(sceneCommands,{parallelWork:true}),makeGraphicsROM(),{gpuPeriod});let i=0;while(!c.halted&&!c.fault&&i++<limit)c.tick();if(!c.halted||c.fault)throw new Error('dual overlap failed');overlap.push({profile:'dual FIFO + work',mainMHz:4,gpuMHz:20/gpuPeriod,mainT:c.main.cpu.ticks,gpuT:c.gpu.cpu.ticks,virtualMs:c.time/20000,videoHash:hash(c.vram.bytes),workHash:hash(c.main.ram.bytes.slice(0x100,0x500)),overflows:c.bridge.overflows,underflows:c.bridge.underflows});}
for(const row of overlap){if(row.videoHash!==overlap[0].videoHash||row.workHash!==overlap[0].workHash)throw new Error('overlap output mismatch');row.relative=overlap[0].virtualMs/row.virtualMs;}console.log('Independent main CPU work:');console.log(JSON.stringify(overlap,null,2));
