import {DualComputer} from './src/dual.mjs';
import {makeFighterROM,makeGraphicsROM,FIGHTER_ANGLES,FIGHTER_RAM} from './src/firmware.mjs';
function benchmark(wireframe){
  const rom=makeFighterROM({wireframe}),gpuROM=makeGraphicsROM({quickClear:true});
  const c=new DualComputer(rom,gpuROM);
  let edges=0;const start=performance.now();
  for(let i=0;i<FIGHTER_ANGLES;i++){
    while(c.bridge.ackWrites<i+1&&!c.fault)c.tickFast();
    if(c.fault)throw new Error(c.fault);
    edges+=c.main.ram.bytes[FIGHTER_RAM.edges-0x4000];
  }
  const seconds=c.time/20000000;
  return {frames:FIGHTER_ANGLES,edges,bytes:c.bridge.sent,virtualSeconds:seconds,virtualFPS:FIGHTER_ANGLES/seconds,wallSeconds:(performance.now()-start)/1000,vramWrites:c.vram.writes,mainROM:rom.length,gpuROM:gpuROM.length};
}
const hidden=benchmark(false),full=benchmark(true);
console.log(JSON.stringify({clocks:'4+10 MHz, 256x192 1bpp, guest clear and 64 angles',hidden,full,edgeReduction:1-hidden.edges/full.edges,byteReduction:1-hidden.bytes/full.bytes,virtualFPSGain:hidden.virtualFPS/full.virtualFPS-1},null,2));
