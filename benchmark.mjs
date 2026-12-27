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
