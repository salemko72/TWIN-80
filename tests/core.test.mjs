import test from 'node:test';
import assert from 'node:assert/strict';
import { Computer } from '../src/core.mjs';
import { makeDemoROM, banner } from '../src/demo.mjs';
const machine = (...bytes) => new Computer(Uint8Array.from(bytes));
const run = c => { for (let i=0;i<10000 && !c.cpu.halted && !c.cpu.fault;i++) c.tick(); assert.ok(c.cpu.halted || c.cpu.fault, 'program did not stop'); return c.snapshot(); };
test('NOP fetch / refresh, 4 T-states, genuine ROM bus data', () => {
  const c = machine(0,0x76); const t1=c.tick(); assert.equal(t1.state.address,0); assert.equal(t1.state.signals.M1,0);
  const t2=c.tick(); assert.equal(t2.state.target,'ROM'); assert.equal(t2.state.data,0); assert.equal(t2.state.driver,'ROM');
  c.tick(); const t4=c.tick(); assert.equal(t4.state.target,'REFRESH'); assert.equal(t4.state.signals.RFSH,0); assert.equal(c.cpu.reg.PC,1); assert.equal(c.cpu.instructions,1);
});
test('LD A,n and memory store/read, exact instruction T-state totals',()=>{
  const c=machine(0x3e,0x2a,0x32,0,0x40,0xaf,0x3a,0,0x40,0x76);
  c.stepInstruction(); assert.equal(c.cpu.ticks,7); assert.equal(c.cpu.reg.A,42);
  c.stepInstruction(); assert.equal(c.cpu.ticks,20); assert.equal(c.ram.bytes[0],42); assert.equal(c.lastEvent.state.writeResult,'written');
  c.stepInstruction(); assert.equal(c.cpu.ticks,24); assert.equal(c.cpu.reg.A,0); assert.equal(c.cpu.reg.F,0x44);
  c.stepInstruction(); assert.equal(c.cpu.ticks,37); assert.equal(c.cpu.reg.A,42); assert.equal(c.lastEvent.state.driver,'RAM');
  c.stepInstruction(); assert.equal(c.cpu.ticks,41); assert.equal(c.cpu.halted,true);
});
test('HL immediate / indirect store & load / increment',()=>{
  const c=machine(0x21,0x00,0x40,0x36,0xa5,0x7e,0x23,0x77,0x76); const s=run(c);
  assert.equal(s.reg.A,0xa5); assert.deepEqual(s.ram.slice(0,2),[0xa5,0xa5]); assert.equal(s.reg.L,1); assert.equal(s.ticks,44);
});
test('DJNZ taken and not taken, relative branch and timing',()=>{
  const c=machine(0x06,2,0x10,0xfe,0x76); c.stepInstruction(); c.stepInstruction(); assert.equal(c.cpu.reg.PC,2); assert.equal(c.cpu.ticks,20); c.stepInstruction(); assert.equal(c.cpu.reg.B,0); assert.equal(c.cpu.reg.PC,4); assert.equal(c.cpu.ticks,28); c.stepInstruction(); assert.equal(c.cpu.ticks,32);
});
test('ROM is read-only, unmapped reads follow explicit open bus policy',()=>{
  const c=machine(0x3e,0x2a,0x32,0,0,0x3a,0,0x50,0x76); c.stepInstruction(); c.stepInstruction(); assert.equal(c.lastEvent.state.writeResult,'read-only'); assert.equal(c.rom.bytes[0],0x3e); c.stepInstruction(); assert.equal(c.cpu.reg.A,0xff); assert.equal(c.lastEvent.state.driver,null);
});
test('terminal output is generated exclusively by guest OUT, I/O high byte is A',()=>{
  const c=machine(0x3e,65,0xd3,0,0x76); assert.equal(c.terminal.text,''); c.stepInstruction(); c.stepInstruction(); assert.equal(c.lastEvent.state.address,0x4100); assert.equal(c.lastEvent.state.signals.IORQ,0); assert.equal(c.terminal.text,'A'); assert.equal(c.cpu.ticks,18);
});
test('demo boots, prints full firmware banner, writes then reads RAM and halts',()=>{
  const c=new Computer(makeDemoROM()); const s=run(c); assert.equal(s.fault,null); assert.equal(s.text,banner); assert.equal(s.ram[0],42); assert.equal(s.reg.A,42); assert.equal(s.ticks,49+37*banner.length); assert.equal(s.instructions,6+4*banner.length); assert.equal(s.halted,true);
});
test('reset reproduces program outcome and clears RAM, terminal, and trace',()=>{
  const c=new Computer(makeDemoROM()); const first=run(c); c.reset(); const start=c.snapshot(); assert.equal(start.text,''); assert.equal(start.ram[0],0); assert.equal(start.ticks,0); assert.equal(start.trace.length,0); assert.deepEqual(run(c),first);
});
test('unsupported instruction faults explicitly instead of silently behaving as NOP',()=>{
  const c=machine(0xed,0x00); const s=run(c); assert.match(s.fault,/Unsupported ED opcode 0x00/); assert.equal(s.instructions,0); assert.equal(s.ticks,8); assert.equal(c.tick(),null);
});
