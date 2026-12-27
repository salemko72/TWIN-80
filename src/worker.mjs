import { Computer } from './core.mjs';
import { makeDemoROM } from './demo.mjs';

const computer = new Computer(makeDemoROM());
let running = false, rate = 100, credit = 0, last = performance.now();
let measured = 0, measureAt = last, measureTicks = 0;
function publish() {
  postMessage({ ...computer.snapshot(), running, rate, measured });
}
function stop() { running = false; credit = 0; }
setInterval(() => {
  const now = performance.now(), elapsed = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (!running) return;
  credit = Math.min(50000, credit + elapsed * rate);
  const count = Math.min(50000, Math.floor(credit));
  credit -= count;
  for (let i = 0; i < count; i++) if (!computer.tick() || computer.cpu.halted || computer.cpu.fault) { stop(); break; }
  if (now - measureAt >= 250 || !running) {
    measured = (computer.cpu.ticks - measureTicks) / Math.max(.001, (now - measureAt) / 1000);
    measureAt = now; measureTicks = computer.cpu.ticks;
  }
  if (count || !running) publish();
}, 25);
onmessage = ({ data }) => {
  switch (data.type) {
    case 'start':
      if (!computer.cpu.halted && !computer.cpu.fault) { running = true; last = measureAt = performance.now(); measureTicks = computer.cpu.ticks; measured = 0; }
      break;
    case 'pause': stop(); measured = 0; break;
    case 'reset': stop(); computer.reset(); measured = 0; break;
    case 'speed': rate = Math.max(1, Math.min(4e6, Number(data.value) || 1)); credit = 0; break;
    case 'step':
      stop(); measured = 0;
      if (data.kind === 'cycle') computer.stepCycle();
      else if (data.kind === 'instruction') computer.stepInstruction();
      else computer.tick();
      break;
  }
  publish();
};
publish();
