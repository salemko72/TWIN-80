import test from 'node:test';
import assert from 'node:assert/strict';
import { assemble } from '../src/assembler.mjs';
import { Computer } from '../src/core.mjs';
test('source assembler labels, bytes, and actual execution',()=>{const bytes=assemble('ORG 0\nLD B,3\nLD A,65\nloop: OUT (0),A\nINC A\nDJNZ loop\nLD (4000h),A\nHALT');const c=new Computer(bytes);for(let i=0;i<100&&!c.cpu.halted&&!c.cpu.fault;i++)c.stepInstruction();assert.equal(c.terminal.text,'ABC');assert.equal(c.ram.bytes[0],68);assert.equal(c.cpu.halted,true);});
test('assembler reports invalid opcodes and addresses explicitly',()=>{assert.throws(()=>assemble('FOO BAR'),/Line 1/);assert.throws(()=>assemble('LD A,256'),/outside/);assert.throws(()=>assemble('JP missing'),/Unknown label/);});
test('every unprefixed instruction byte decodes (prefix bytes excluded)',()=>{for(let i=0;i<256;i++){if([0xcb,0xdd,0xed,0xfd].includes(i))continue;const c=new Computer(Uint8Array.of(i,0,0));c.stepInstruction();assert.equal(c.cpu.fault,null,`opcode ${i.toString(16)}`);assert.equal(c.cpu.instructions,1);}});
