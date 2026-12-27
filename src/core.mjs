// TWIN-80 Phase I-A. Original, intentionally partial Z80 implementation.
// Events describe whole T-state snapshots, not sub-clock-edge waveforms.
const BYTE = 0xff;
const WORD = 0xffff;
export const hex = (n, w = 2) => n == null ? 'Z' : (n >>> 0).toString(16).toUpperCase().padStart(w, '0');
const inactive = () => ({ M1: 1, MREQ: 1, IORQ: 1, RD: 1, WR: 1, RFSH: 1 });

export class ROM {
  constructor(image, size = 0x4000) {
    if (image.length > size) throw new RangeError('ROM image exceeds capacity');
    this.bytes = new Uint8Array(size).fill(0xff);
    this.bytes.set(image);
  }
  read(offset) { return this.bytes[offset]; }
  write() { return false; }
}

export class RAM {
  constructor(size = 0x1000) { this.bytes = new Uint8Array(size); }
  read(offset) { return this.bytes[offset]; }
  write(offset, value) { this.bytes[offset] = value & BYTE; return true; }
  reset() { this.bytes.fill(0); }
}

export class SerialOutput {
  constructor() { this.reset(); }
  reset() { this.text = ''; }
  write(value) {
    if (value === 10) this.text += '\n';
    else if (value === 13) this.text += ''; // CR is ignored by this diagnostic device.
    else if (value >= 32 && value <= 126) this.text += String.fromCharCode(value);
    else this.text += `\\x${hex(value)}`;
    this.text = this.text.slice(-8192);
  }
}

export class AddressDecoder {
  memory(address) {
    if (address >= 0 && address < 0x4000) return { name: 'ROM', offset: address };
    if (address >= 0x4000 && address < 0x5000) return { name: 'RAM', offset: address - 0x4000 };
    return { name: 'UNMAPPED', offset: null };
  }
  io(address) { return (address & BYTE) === 0 ? { name: 'TERMINAL', offset: 0 } : { name: 'UNMAPPED', offset: null }; }
}

export class BoardBus {
  constructor(rom, ram, terminal, decoder = new AddressDecoder()) {
    Object.assign(this, { rom, ram, terminal, decoder });
    this.idle();
  }
  idle() { this.state = { address: null, data: null, driver: null, target: null, signals: inactive(), writeResult: null }; }
  drive({ address = null, data = null, signals = {}, commitWrite = false }) {
    const s = { address, data, driver: data == null ? null : 'CPU', target: null, signals: { ...inactive(), ...signals }, writeResult: null };
    if (s.signals.MREQ === 0 && s.signals.IORQ === 0) throw new Error('Conflicting memory and I/O select');
    if (s.signals.RD === 0 && s.signals.WR === 0) throw new Error('Conflicting read and write signals');
    if (s.signals.MREQ === 0 && s.signals.RFSH === 0) s.target = 'REFRESH';
    else if (s.signals.MREQ === 0 || s.signals.IORQ === 0) {
      const io = s.signals.IORQ === 0;
      const selected = io ? this.decoder.io(address) : this.decoder.memory(address);
      s.target = selected.name;
      if (s.signals.RD === 0 && !io && (selected.name === 'ROM' || selected.name === 'RAM')) {
        if (s.driver) throw new Error('Data-bus contention');
        s.data = this[selected.name.toLowerCase()].read(selected.offset);
        s.driver = selected.name;
      }
      if (s.signals.WR === 0 && commitWrite) {
        if (s.driver !== 'CPU') throw new Error('Write without a data driver');
        if (selected.name === 'RAM') { this.ram.write(selected.offset, data); s.writeResult = 'written'; }
        else if (selected.name === 'TERMINAL') { this.terminal.write(data); s.writeResult = 'output'; }
        else s.writeResult = selected.name === 'ROM' ? 'read-only' : 'unmapped';
      }
    }
    this.state = s;
    return s;
  }
  sample() { return this.state.data ?? BYTE; } // Explicit open-bus policy for this virtual board.
}

const names = {
  0x00: 'NOP', 0x06: 'LD B,n', 0x0e: 'LD C,n', 0x10: 'DJNZ e',
  0x16: 'LD D,n', 0x1e: 'LD E,n', 0x21: 'LD HL,nn', 0x23: 'INC HL',
  0x26: 'LD H,n', 0x2e: 'LD L,n', 0x32: 'LD (nn),A', 0x36: 'LD (HL),n',
  0x3a: 'LD A,(nn)', 0x3e: 'LD A,n', 0x76: 'HALT', 0x77: 'LD (HL),A',
  0x7e: 'LD A,(HL)', 0xaf: 'XOR A', 0xc3: 'JP nn', 0xd3: 'OUT (n),A',
};
export const supportedOpcodes = Object.freeze({ ...names });

export class Z80 {
  constructor(bus) { this.bus = bus; this.reset(); }
  reset() {
    // Deterministic simulator initialization; not a claim about power-on undefined registers.
    this.reg = { A: 0, F: 0, B: 0, C: 0, D: 0, E: 0, H: 0, L: 0, I: 0, R: 0, SP: 0x4fff, PC: 0 };
    this.queue = []; this.current = null; this.halted = false; this.fault = null;
    this.ticks = 0; this.instructions = 0; this.opcode = null; this.instruction = 'RESET'; this.instructionAddress = 0;
  }
  get HL() { return (this.reg.H << 8) | this.reg.L; }
  set HL(n) { this.reg.H = (n >> 8) & BYTE; this.reg.L = n & BYTE; }
  regPCInc() { this.reg.PC = (this.reg.PC + 1) & WORD; }
  cycle(kind, length, address, value, done, label = kind) { this.queue.push({ kind, length, address, value, done, label, phase: 0 }); }
  imm(done) { this.cycle('read', 3, () => this.reg.PC, null, value => { this.regPCInc(); done(value); }, 'operand'); }
  word(done) { this.imm(lo => this.imm(hi => done((hi << 8) | lo))); }
  internal(length, done, label) { this.cycle('internal', length, null, null, done, label); }
  decode(op) {
    const regLoads = { 0x06: 'B', 0x0e: 'C', 0x16: 'D', 0x1e: 'E', 0x26: 'H', 0x2e: 'L', 0x3e: 'A' };
    this.instruction = names[op] ?? `UNSUPPORTED ${hex(op)}`;
    if (regLoads[op]) { this.imm(value => { this.reg[regLoads[op]] = value; }); return; }
    switch (op) {
      case 0x00: break;
      case 0x10: // DJNZ: 4 fetch + 1 internal + 3 operand + 5 taken.
        this.internal(1, () => { this.reg.B = (this.reg.B - 1) & BYTE; }, 'decrement B');
        this.imm(value => { if (this.reg.B !== 0) this.internal(5, () => { this.reg.PC = (this.reg.PC + (value < 128 ? value : value - 256)) & WORD; }, 'relative branch'); });
        break;
      case 0x21: this.word(value => { this.HL = value; }); break;
      case 0x23: this.internal(2, () => { this.HL = (this.HL + 1) & WORD; }, 'increment HL'); break;
      case 0x32: this.word(address => this.cycle('write', 3, () => address, () => this.reg.A, null, 'store A')); break;
      case 0x36: this.imm(value => this.cycle('write', 3, () => this.HL, () => value, null, 'store immediate')); break;
      case 0x3a: this.word(address => this.cycle('read', 3, () => address, null, value => { this.reg.A = value; }, 'load A')); break;
      case 0x76: this.halted = true; break; // Phase I-A stops at HALT; interrupt-driven resume is not implemented.
      case 0x77: this.cycle('write', 3, () => this.HL, () => this.reg.A, null, 'store A'); break;
      case 0x7e: this.cycle('read', 3, () => this.HL, null, value => { this.reg.A = value; }, 'load A'); break;
      case 0xaf: this.reg.A = 0; this.reg.F = 0x44; break; // Z and even parity set, remaining flags clear.
      case 0xc3: this.word(address => { this.reg.PC = address; }); break;
      case 0xd3: this.imm(port => this.cycle('io-write', 4, () => (this.reg.A << 8) | port, () => this.reg.A, null, 'output A')); break;
      default: this.fault = `Unsupported opcode 0x${hex(op)} at 0x${hex(this.instructionAddress, 4)}`;
    }
  }
  step() {
    if (this.halted || this.fault) return null;
    if (!this.current) {
      if (!this.queue.length) {
        this.instructionAddress = this.reg.PC;
        this.instruction = 'FETCH';
        this.opcode = null;
        this.cycle('fetch', 4, () => this.reg.PC, null, null, 'opcode fetch');
      }
      this.current = this.queue.shift();
      this.current.addr = this.current.address ? this.current.address() : null;
      this.current.val = this.current.value ? this.current.value() : null;
    }
    const c = this.current;
    const p = ++c.phase;
    this.ticks++;
    let state; let eventKind; let summary; let why;
    const loc = c.addr == null ? '' : `0x${hex(c.addr, 4)}`;
    if (c.kind === 'fetch' && p === 4) {
      const refreshAddress = (this.reg.I << 8) | (this.reg.R & 0x7f);
      state = this.bus.drive({ address: refreshAddress, signals: { MREQ: 0, RFSH: 0 } });
      this.decode(this.opcode);
      eventKind = 'refresh'; summary = `CPU dekodira instrukciju ${this.instruction}. Na sabirnici je signal osvježavanja memorije.`;
      why = 'Z80 koristi refresh ciklus za dinamičku memoriju. Naša SRAM memorija ga ne treba, ali signal je vidljiv.';
    } else if (c.kind === 'internal') {
      state = this.bus.drive({});
      eventKind = 'internal'; summary = `CPU interno obrađuje operaciju: ${c.label}.`;
      why = 'Za ovaj dio instrukcije ne treba pristup vanjskoj memoriji.';
      if (p === c.length) c.done?.();
    } else {
      const isRead = c.kind === 'fetch' || c.kind === 'read';
      const io = c.kind === 'io-write';
      const signals = c.kind === 'fetch' ? { M1: 0 } : {};
      if (p > 1) Object.assign(signals, io ? { IORQ: 0, WR: 0 } : isRead ? { MREQ: 0, RD: 0 } : { MREQ: 0, WR: 0 });
      const atEnd = p === c.length;
      state = this.bus.drive({ address: c.addr, signals, data: isRead ? null : c.val, commitWrite: atEnd && !isRead });
      if (p === 1) {
        eventKind = 'address'; summary = `CPU postavlja ${io ? 'I/O adresu' : 'adresu memorije'} ${loc} na adresnu sabirnicu.`;
        why = 'Adresa određuje kojoj memorijskoj lokaciji ili uređaju CPU želi pristupiti.';
      } else if (isRead) {
        eventKind = 'read'; const val = this.bus.sample();
        summary = `${state.target} daje podatak 0x${hex(val)} sa adrese ${loc}.${p === 3 ? ' Procesor ga preuzima.' : ''}`;
        why = c.kind === 'fetch' ? 'Procesor čita prvi bajt instrukcije da bi saznao koju operaciju treba izvršiti.' : 'Podatak je operand ili vrijednost potrebna instrukciji.';
        if (p === 3) {
          if (c.kind === 'fetch') { this.opcode = val; this.regPCInc(); this.reg.R = (this.reg.R & 0x80) | ((this.reg.R + 1) & 0x7f); }
          else c.done?.(val);
        }
      } else {
        eventKind = io ? 'io-write' : 'write';
        summary = `CPU šalje 0x${hex(c.val)} prema ${state.target} na ${loc}.${atEnd ? ' Upis: ' + state.writeResult + '.' : ''}`;
        why = io ? 'Izlazna komanda šalje podatak periferiji preko odabranog I/O porta.' : 'Instrukcija pohranjuje izračunatu ili odabranu vrijednost.';
        if (atEnd) c.done?.();
      }
    }
    const cycleDone = p === c.length;
    const instructionDone = cycleDone && this.queue.length === 0 && !this.fault;
    if (cycleDone) this.current = null;
    if (instructionDone) this.instructions++;
    return { tick: this.ticks, phase: c.kind === 'io-write' ? ['T1','T2','TW','T3'][p - 1] : `T${p}`, cycle: c.label,
      kind: eventKind, summary, why, state, cycleDone, instructionDone, instruction: this.instruction, address: this.instructionAddress };
  }
}

export class Computer {
  constructor(romImage) {
    this.rom = new ROM(romImage); this.ram = new RAM(); this.terminal = new SerialOutput();
    this.bus = new BoardBus(this.rom, this.ram, this.terminal); this.cpu = new Z80(this.bus); this.events = []; this.lastEvent = null;
  }
  reset() { this.ram.reset(); this.terminal.reset(); this.bus.idle(); this.cpu.reset(); this.events = []; this.lastEvent = null; }
  tick() {
    const e = this.cpu.step();
    if (e) { this.lastEvent = e; this.events.push(e); if (this.events.length > 160) this.events.shift(); }
    return e;
  }
  stepCycle() { let e; do { e = this.tick(); } while (e && !e.cycleDone); return e; }
  stepInstruction() { let e; do { e = this.tick(); } while (e && !e.instructionDone && !this.cpu.fault); return e; }
  snapshot() {
    return { reg: { ...this.cpu.reg }, ticks: this.cpu.ticks, instructions: this.cpu.instructions, opcode: this.cpu.opcode,
      instruction: this.cpu.instruction, instructionAddress: this.cpu.instructionAddress, halted: this.cpu.halted, fault: this.cpu.fault,
      bus: this.bus.state, event: this.lastEvent, text: this.terminal.text, ram: Array.from(this.ram.bytes.slice(0, 32)), trace: this.events.slice(-10) };
  }
}
