// TWIN-80. Original Z80 functional core, with explicit machine cycles.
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
  constructor(rom, ram, terminal, decoder = new AddressDecoder(), devices = {}, ports = {}) {
    Object.assign(this, { rom, ram, terminal, decoder });
    this.devices = { ROM: rom, RAM: ram, ...devices }; this.ports = ports;
    this.idle();
  }
  idle() { this.state = { address: null, data: null, driver: null, target: null, signals: inactive(), writeResult: null }; }
  drive({ address = null, data = null, signals = {}, commitWrite = false, commitRead = false }) {
    const s = { address, data, driver: data == null ? null : 'CPU', target: null, signals: { ...inactive(), ...signals }, writeResult: null };
    if (s.signals.MREQ === 0 && s.signals.IORQ === 0) throw new Error('Conflicting memory and I/O select');
    if (s.signals.RD === 0 && s.signals.WR === 0) throw new Error('Conflicting read and write signals');
    if (s.signals.MREQ === 0 && s.signals.RFSH === 0) s.target = 'REFRESH';
    else if (s.signals.MREQ === 0 || s.signals.IORQ === 0) {
      const io = s.signals.IORQ === 0;
      const selected = io ? this.decoder.io(address) : this.decoder.memory(address);
      s.target = selected.name;
      const device = io ? this.ports[selected.name] : this.devices[selected.name];
      if (s.signals.RD === 0 && device?.read) {
        if (s.driver) throw new Error('Data-bus contention');
        s.data = device.read(selected.offset, commitRead);
        if (s.data != null) s.driver = selected.name;
      }
      if (s.signals.WR === 0 && commitWrite) {
        if (s.driver !== 'CPU') throw new Error('Write without a data driver');
        if (!io && device?.write) { s.writeResult = device.write(selected.offset, data) ? 'written' : 'read-only'; }
        else if (selected.name === 'TERMINAL') { this.terminal.write(data); s.writeResult = 'output'; }
        else if (io && device?.write) { s.writeResult = device.write(selected.offset, data) ? 'output' : 'rejected'; }
        else s.writeResult = selected.name === 'ROM' ? 'read-only' : 'unmapped';
      }
    }
    this.state = s;
    return s;
  }
  // Fast mode omits bus previews and presentation allocations, never committed reads/writes.
  readFast(address,io){const selected=io?this.decoder.io(address):this.decoder.memory(address);const device=io?this.ports[selected.name]:this.devices[selected.name];return device?.read?.(selected.offset,true)??BYTE;}
  writeFast(address,data,io){const selected=io?this.decoder.io(address):this.decoder.memory(address);const device=io?this.ports[selected.name]:this.devices[selected.name];if(!io&&device?.write)device.write(selected.offset,data);else if(selected.name==='TERMINAL')this.terminal.write(data);else if(io&&device?.write)device.write(selected.offset,data);}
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
const S=128,Z=64,Y=32,H=16,X=8,P=4,N=2,C=1;
const parity = n => { n ^= n >> 4; n ^= n >> 2; n ^= n >> 1; return !(n & 1); };
const sz = n => (n & (S|Y|X)) | (n === 0 ? Z : 0);
const szp = n => sz(n) | (parity(n) ? P : 0);
const rnames = ['B','C','D','E','H','L','(HL)','A'];
const pairs = ['BC','DE','HL','SP'];
const condNames = ['NZ','Z','NC','C','PO','PE','P','M'];

export class Z80 {
  constructor(bus, stackTop = 0x4fff) { this.bus = bus; this.stackTop = stackTop; this.reset(); }
  reset() {
    // Deterministic simulator initialization; not a claim about power-on undefined registers.
    this.reg = { A: 0, F: 0, B: 0, C: 0, D: 0, E: 0, H: 0, L: 0, I: 0, R: 0, SP: this.stackTop, PC: 0, IX: 0, IY: 0, IFF1: 0, IFF2: 0, IM: 0 };
    this.alt = { A:0,F:0,B:0,C:0,D:0,E:0,H:0,L:0 };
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
  prefix(label,decode){this.instruction=label;this.cycle('fetch',4,()=>this.reg.PC,null,decode,`${label} opcode fetch`);}
  getPair(p) { return p === 'SP' ? this.reg.SP : (this.reg[p[0]] << 8) | this.reg[p[1]]; }
  setPair(p,n) { n &= WORD; if(p==='SP')this.reg.SP=n; else { this.reg[p[0]]=n>>8;this.reg[p[1]]=n&BYTE; } }
  read8(i,done) { if(i===6)this.cycle('read',3,()=>this.HL,null,done,'read (HL)');else done(this.reg[rnames[i]]); }
  write8(i,v) { if(i===6)this.cycle('write',3,()=>this.HL,()=>v,null,'write (HL)');else this.reg[rnames[i]]=v; }
  condition(i) { const f=this.reg.F; return [!(f&Z),!!(f&Z),!(f&C),!!(f&C),!(f&P),!!(f&P),!(f&S),!!(f&S)][i]; }
  push(v, done) { this.cycle('write',3,()=>{this.reg.SP=(this.reg.SP-1)&WORD;return this.reg.SP},()=>v>>8,null,'push high');this.cycle('write',3,()=>{this.reg.SP=(this.reg.SP-1)&WORD;return this.reg.SP},()=>v&BYTE,done,'push low'); }
  pop(done) { this.cycle('read',3,()=>this.reg.SP,null,lo=>{this.reg.SP=(this.reg.SP+1)&WORD;this.cycle('read',3,()=>this.reg.SP,null,hi=>{this.reg.SP=(this.reg.SP+1)&WORD;done((hi<<8)|lo)},'pop high')},'pop low'); }
  alu(k,b) { const a=this.reg.A,carry=(k===1||k===3)?this.reg.F&C:0;let v,f;
    if(k<4||k===7){const sub=k===2||k===3||k===7;const raw=sub?a-b-carry:a+b+carry;v=raw&BYTE;f=sz(v)|(sub?N:0)|((a^b^v)&16?H:0)|((sub?(a^b)&(a^v):~(a^b)&(a^v))&128?P:0)|(raw<0||raw>255?C:0);if(k===7)f=(f&~(Y|X))|(b&(Y|X));else this.reg.A=v;}
    else{v=k===4?a&b:k===5?a^b:a|b;f=szp(v)|(k===4?H:0);this.reg.A=v;}this.reg.F=f;
  }
  incdec(v,dec) {const n=(v+(dec?-1:1))&BYTE;this.reg.F=(this.reg.F&C)|sz(n)|(dec?N:0)|((dec?(v&15)===0:(v&15)===15)?H:0)|((dec?v===128:v===127)?P:0);return n;}
  add16(p,b,sub=false,withCarry=false){const a=this.getWide(p),carry=withCarry?(this.reg.F&C):0,raw=sub?a-b-carry:a+b+carry,n=raw&WORD;this.setWide(p,n);let f=((n>>8)&(Y|X))|((a^b^n)&0x1000?H:0)|(raw<0||raw>WORD?C:0);if(withCarry)f|=(n&0x8000?S:0)|(n===0?Z:0)|(sub?N:0)|((sub?(a^b)&(a^n):~(a^b)&(a^n))&0x8000?P:0);else f|=this.reg.F&(S|Z|P);this.reg.F=f;}
  getWide(p){return p==='IX'||p==='IY'?this.reg[p]:this.getPair(p);}
  setWide(p,v){if(p==='IX'||p==='IY')this.reg[p]=v&WORD;else this.setPair(p,v);}
  cbValue(op,v,address=null){const group=op>>6,k=(op>>3)&7;let n=v;
    if(group===0){const oldC=this.reg.F&C,high=v>>7,low=v&1;const carry=k===0||k===2||k===4||k===6?high:low;n=[(v<<1)|high,(v>>1)|(low<<7),(v<<1)|oldC,(v>>1)|(oldC<<7),v<<1,(v>>1)|(v&128),(v<<1)|1,v>>1][k]&BYTE;this.reg.F=szp(n)|carry;}
    else if(group===1){const bit=v&(1<<k);this.reg.F=(this.reg.F&C)|H|(bit?0:Z|P)|(k===7&&bit?S:0)|((address==null?v:address>>8)&(Y|X));}
    else if(group===2)n=v&~(1<<k);else n=v|(1<<k);return n;
  }
  decodeCB(op,index=null,address=null){const g=op>>6,k=(op>>3)&7,r=op&7,operand=index?`(${index}+d)`:rnames[r];this.instruction=g===0?`${['RLC','RRC','RL','RR','SLA','SRA','SLL','SRL'][k]} ${operand}`:`${['','BIT','RES','SET'][g]} ${k},${operand}`;const action=v=>{const n=this.cbValue(op,v,index?address:null);if(g!==1){if(index){this.cycle('write',3,()=>address,()=>n,null,'indexed write');if(r!==6)this.reg[rnames[r]]=n;}else this.write8(r,n);}};
    if(index){this.cycle('read',3,()=>address,null,v=>this.internal(1,()=>action(v),'bit operation'),'indexed read');}
    else this.read8(r,v=>{if(r===6)this.internal(1,()=>action(v),'bit operation');else action(v);});
  }
  decodeED(op){const pair=pairs[(op>>4)&3],r=(op>>3)&7;
    if((op&0xc7)===0x40){this.instruction=`IN ${r===6?'(C)':rnames[r]+',(C)'}`;this.cycle('io-read',4,()=>this.getPair('BC'),null,v=>{if(r!==6)this.reg[rnames[r]]=v;this.reg.F=(this.reg.F&C)|szp(v)},'input (C)');return;}
    if((op&0xc7)===0x41){this.instruction=`OUT (C),${r===6?'0':rnames[r]}`;this.cycle('io-write',4,()=>this.getPair('BC'),()=>r===6?0:this.reg[rnames[r]],null,'output (C)');return;}
    if((op&0xcf)===0x42||(op&0xcf)===0x4a){const sub=(op&8)===0;this.instruction=`${sub?'SBC':'ADC'} HL,${pair}`;this.internal(7,()=>this.add16('HL',this.getPair(pair),sub,true),'16-bit ALU');return;}
    if((op&0xcf)===0x43){this.instruction=`LD (nn),${pair}`;this.word(a=>{this.cycle('write',3,()=>a,()=>this.getPair(pair)&BYTE,null,'store low');this.cycle('write',3,()=>((a+1)&WORD),()=>this.getPair(pair)>>8,null,'store high')});return;}
    if((op&0xcf)===0x4b){this.instruction=`LD ${pair},(nn)`;this.word(a=>this.cycle('read',3,()=>a,null,lo=>this.cycle('read',3,()=>((a+1)&WORD),null,hi=>this.setPair(pair,(hi<<8)|lo),'load high'),'load low'));return;}
    if((op&0xc7)===0x44){this.instruction='NEG';const v=this.reg.A;this.reg.A=0;this.alu(2,v);return;}
    if((op&0xc7)===0x45){this.instruction=op===0x4d?'RETI':'RETN';this.pop(v=>{this.reg.PC=v;this.reg.IFF1=this.reg.IFF2});return;}
    if((op&0xc7)===0x46){this.instruction='IM';this.reg.IM=[0,0,1,2,0,0,1,2][r];return;}
    if(op===0x47||op===0x4f||op===0x57||op===0x5f){const reg=(op&8)?'R':'I',toA=!!(op&16);this.instruction=toA?`LD A,${reg}`:`LD ${reg},A`;this.internal(1,()=>{if(toA){this.reg.A=this.reg[reg];this.reg.F=(this.reg.F&C)|sz(this.reg.A)|(this.reg.IFF2?P:0);}else this.reg[reg]=this.reg.A;},'special register');return;}
    if(op===0x67||op===0x6f){this.instruction=op===0x67?'RRD':'RLD';this.cycle('read',3,()=>this.HL,null,v=>this.internal(4,()=>{const a=this.reg.A;let mem;if(op===0x67){mem=(a&15)<<4|v>>4;this.reg.A=(a&240)|(v&15);}else{mem=(v<<4|a&15)&BYTE;this.reg.A=(a&240)|(v>>4);}this.reg.F=(this.reg.F&C)|szp(this.reg.A);this.cycle('write',3,()=>this.HL,()=>mem,null,'nibble write')},'nibble rotation'),'nibble read');return;}
    if([0xa0,0xa8,0xb0,0xb8,0xa1,0xa9,0xb1,0xb9].includes(op)){const compare=!!(op&1),dec=!!(op&8),repeat=!!(op&16),dir=dec?-1:1;this.instruction=compare?(repeat?(dec?'CPDR':'CPIR'):(dec?'CPD':'CPI')):(repeat?(dec?'LDDR':'LDIR'):(dec?'LDD':'LDI'));
      this.cycle('read',3,()=>this.HL,null,v=>{const finish=()=>{this.HL=(this.HL+dir)&WORD;this.setPair('BC',this.getPair('BC')-1);const bc=this.getPair('BC');if(compare){const result=(this.reg.A-v)&BYTE,half=(this.reg.A^v^result)&H,adjust=(result-(half?1:0))&BYTE;this.reg.F=(this.reg.F&C)|N|(result&S)|(result===0?Z:0)|half|(bc?P:0)|(adjust&8)|((adjust&2)<<4);}else{this.setPair('DE',this.getPair('DE')+dir);const sum=(this.reg.A+v)&BYTE;this.reg.F=(this.reg.F&(S|Z|C))|(bc?P:0)|(sum&8)|((sum&2)<<4);}if(repeat&&bc&&(!compare||!(this.reg.F&Z)))this.internal(5,()=>{this.reg.PC=(this.reg.PC-2)&WORD},'repeat block instruction');};if(compare)this.internal(5,finish,'block compare');else{this.cycle('write',3,()=>this.getPair('DE'),()=>v,null,'block write');this.internal(2,finish,'block transfer');}},'block read');return;}
    if([0xa2,0xaa,0xb2,0xba,0xa3,0xab,0xb3,0xbb].includes(op)){const out=!!(op&1),dec=!!(op&8),repeat=!!(op&16),dir=dec?-1:1;this.instruction=out?(repeat?(dec?'OTDR':'OTIR'):(dec?'OUTD':'OUTI')):(repeat?(dec?'INDR':'INIR'):(dec?'IND':'INI'));
      const finish=v=>{this.HL=(this.HL+dir)&WORD;if(!out)this.reg.B=(this.reg.B-1)&BYTE;const sum=v+(out?this.reg.L:(this.reg.C+dir)&BYTE);this.reg.F=sz(this.reg.B)|(v&128?N:0)|(sum>255?H|C:0)|(parity((sum&7)^this.reg.B)?P:0);if(repeat&&this.reg.B)this.internal(5,()=>{this.reg.PC=(this.reg.PC-2)&WORD},'repeat block I/O');};
      if(out){this.cycle('read',3,()=>this.HL,null,v=>this.internal(1,()=>{this.reg.B=(this.reg.B-1)&BYTE;this.cycle('io-write',4,()=>this.getPair('BC'),()=>v,()=>finish(v),'block output')},'block I/O setup'),'block read');}
      else{this.cycle('io-read',4,()=>this.getPair('BC'),null,v=>{this.cycle('write',3,()=>this.HL,()=>v,null,'block write');this.internal(1,()=>finish(v),'block input update')},'block input');}return;}
    this.fault=`Unsupported ED opcode 0x${hex(op)} at 0x${hex(this.instructionAddress,4)}`;this.instruction=`UNSUPPORTED ED ${hex(op)}`;
  }
  decodeIndex(op,p){const r=(op>>3)&7,s=op&7,indexName=i=>i===4?p+'H':i===5?p+'L':rnames[i],get=i=>i===4?this.reg[p]>>8:i===5?this.reg[p]&BYTE:this.reg[rnames[i]],set=(i,v)=>{if(i===4)this.reg[p]=(this.reg[p]&255)|(v<<8);else if(i===5)this.reg[p]=(this.reg[p]&0xff00)|v;else this.reg[rnames[i]]=v;};
    if(op===0xdd||op===0xfd){const n=op===0xdd?'IX':'IY';this.prefix(n,v=>this.decodeIndex(v,n));return;}
    if(op===0xcb){this.imm(d=>{const address=(this.reg[p]+(d<128?d:d-256))&WORD;this.imm(v=>this.internal(2,()=>this.decodeCB(v,p,address),'indexed bit setup'));});return;}
    if(op===0xed){this.prefix('ED',v=>this.decodeED(v));return;}
    if(op===0x21){this.instruction=`LD ${p},nn`;this.word(v=>this.reg[p]=v);return;}
    if(op===0x22||op===0x2a){this.instruction=op===0x22?`LD (nn),${p}`:`LD ${p},(nn)`;this.word(a=>{if(op===0x22){this.cycle('write',3,()=>a,()=>this.reg[p]&BYTE,null,'store low');this.cycle('write',3,()=>((a+1)&WORD),()=>this.reg[p]>>8,null,'store high');}else this.cycle('read',3,()=>a,null,lo=>this.cycle('read',3,()=>((a+1)&WORD),null,hi=>{this.reg[p]=hi<<8|lo},'load high'),'load low');});return;}
    if(op===0x23||op===0x2b){const dec=op===0x2b;this.instruction=`${dec?'DEC':'INC'} ${p}`;this.internal(2,()=>{this.reg[p]=(this.reg[p]+(dec?-1:1))&WORD},'index update');return;}
    if((op&0xcf)===0x09){const pair=pairs[(op>>4)&3]==='HL'?p:pairs[(op>>4)&3];this.instruction=`ADD ${p},${pair}`;this.internal(7,()=>this.add16(p,this.getWide(pair)),'index add');return;}
    if(op===0xe1||op===0xe5){this.instruction=`${op===0xe1?'POP':'PUSH'} ${p}`;if(op===0xe1)this.pop(v=>this.reg[p]=v);else this.internal(1,()=>this.push(this.reg[p]),'push setup');return;}
    if(op===0xe9){this.instruction=`JP (${p})`;this.reg.PC=this.reg[p];return;}if(op===0xf9){this.instruction=`LD SP,${p}`;this.internal(2,()=>this.reg.SP=this.reg[p],'stack pointer update');return;}
    if(op===0xe3){this.exchangeStack(p);return;}
    if(op===0x36){this.instruction=`LD (${p}+d),n`;this.imm(d=>this.imm(v=>this.internal(2,()=>this.cycle('write',3,()=>((this.reg[p]+(d<128?d:d-256))&WORD),()=>v,null,'indexed store'),'indexed address')));return;}
    if(op===0x34||op===0x35){const dec=op===0x35;this.instruction=`${dec?'DEC':'INC'} (${p}+d)`;this.imm(d=>this.internal(5,()=>{const address=(this.reg[p]+(d<128?d:d-256))&WORD;this.cycle('read',3,()=>address,null,v=>this.internal(1,()=>{const n=this.incdec(v,dec);this.cycle('write',3,()=>address,()=>n,null,'indexed write')},'indexed modify'),'indexed read')},'indexed address'));return;}
    if(op>=0x40&&op<=0x7f&&op!==0x76&&(r===6||s===6)){const load=s===6;this.instruction=load?`LD ${rnames[r]},(${p}+d)`:`LD (${p}+d),${rnames[s]}`;this.imm(d=>this.internal(5,()=>{const address=(this.reg[p]+(d<128?d:d-256))&WORD;if(load)this.cycle('read',3,()=>address,null,v=>{this.reg[rnames[r]]=v},'indexed load');else this.cycle('write',3,()=>address,()=>this.reg[rnames[s]],null,'indexed store')},'indexed address'));return;}
    if(op>=0x40&&op<=0x7f&&op!==0x76){this.instruction=`LD ${indexName(r)},${indexName(s)}`;set(r,get(s));return;}
    if(op>=0x80&&op<=0xbf){const k=r;this.instruction=`${['ADD A','ADC A','SUB','SBC A','AND','XOR','OR','CP'][k]} ${s===6?`(${p}+d)`:indexName(s)}`;if(s===6)this.imm(d=>this.internal(5,()=>this.cycle('read',3,()=>((this.reg[p]+(d<128?d:d-256))&WORD),null,v=>this.alu(k,v),'indexed operand'),'indexed address'));else this.alu(k,get(s));return;}
    if([0x24,0x25,0x2c,0x2d].includes(op)){this.instruction=`${op&1?'DEC':'INC'} ${indexName(r)}`;set(r,this.incdec(get(r),!!(op&1)));return;}
    if(op===0x26||op===0x2e){this.instruction=`LD ${indexName(r)},n`;this.imm(v=>set(r,v));return;}
    this.decode(op); // prefix ignored on unaffected instructions
  }
  exchangeStack(p){this.instruction=`EX (SP),${p}`;const value=this.getWide(p),address=this.reg.SP;this.cycle('read',3,()=>address,null,lo=>this.cycle('read',3,()=>((address+1)&WORD),null,hi=>this.internal(1,()=>{this.cycle('write',3,()=>((address+1)&WORD),()=>value>>8,null,'exchange high');this.cycle('write',3,()=>address,()=>value&BYTE,null,'exchange low');this.internal(2,()=>this.setWide(p,hi<<8|lo),'exchange pair')},'exchange setup'),'stack high'),'stack low');}
  decode(op) {
    const regLoads = { 0x06: 'B', 0x0e: 'C', 0x16: 'D', 0x1e: 'E', 0x26: 'H', 0x2e: 'L', 0x3e: 'A' };
    this.instruction = names[op] ?? `UNSUPPORTED ${hex(op)}`;
    if (regLoads[op]) { this.imm(value => { this.reg[regLoads[op]] = value; }); return; }
    if(op>=0x40&&op<=0x7f&&op!==0x76){const d=(op>>3)&7,s=op&7;this.instruction=`LD ${rnames[d]},${rnames[s]}`;this.read8(s,v=>this.write8(d,v));return;}
    if(op>=0x80&&op<=0xbf){const k=(op>>3)&7,s=op&7;this.instruction=`${['ADD A','ADC A','SUB','SBC A','AND','XOR','OR','CP'][k]} ${rnames[s]}`;this.read8(s,v=>this.alu(k,v));return;}
    if((op&0xc7)===0x04||(op&0xc7)===0x05){const i=(op>>3)&7,dec=!!(op&1);this.instruction=`${dec?'DEC':'INC'} ${rnames[i]}`;this.read8(i,v=>{if(i===6)this.internal(1,()=>this.write8(i,this.incdec(v,dec)),'modify byte');else this.write8(i,this.incdec(v,dec));});return;}
    if((op&0xcf)===0x01){const p=pairs[(op>>4)&3];this.instruction=`LD ${p},nn`;this.word(v=>this.setPair(p,v));return;}
    if((op&0xcf)===0x03||(op&0xcf)===0x0b){const p=pairs[(op>>4)&3],dec=!!(op&8);this.instruction=`${dec?'DEC':'INC'} ${p}`;this.internal(2,()=>this.setPair(p,this.getPair(p)+(dec?-1:1)),'16-bit update');return;}
    if((op&0xcf)===0x09){const p=pairs[(op>>4)&3];this.instruction=`ADD HL,${p}`;this.internal(7,()=>{const a=this.HL,b=this.getPair(p),n=a+b;this.HL=n;this.reg.F=(this.reg.F&(S|Z|P))|((n>>8)&(Y|X))|((a^b^n)&0x1000?H:0)|(n>WORD?C:0)},'16-bit addition');return;}
    if((op&0xc7)===0xc6){const k=(op>>3)&7;this.instruction=`${['ADD A','ADC A','SUB','SBC A','AND','XOR','OR','CP'][k]} n`;this.imm(v=>this.alu(k,v));return;}
    if((op&0xc7)===0xc2){const k=(op>>3)&7;this.instruction=`JP ${condNames[k]},nn`;this.word(v=>{if(this.condition(k))this.reg.PC=v});return;}
    if((op&0xc7)===0xc4||op===0xcd){const k=(op>>3)&7;this.instruction=op===0xcd?'CALL nn':`CALL ${condNames[k]},nn`;this.word(v=>{if(op===0xcd||this.condition(k))this.internal(1,()=>this.push(this.reg.PC,()=>{this.reg.PC=v}),'call setup')});return;}
    if((op&0xc7)===0xc0){const k=(op>>3)&7;this.instruction=`RET ${condNames[k]}`;this.internal(1,()=>{if(this.condition(k))this.pop(v=>{this.reg.PC=v})},'return condition');return;}
    if((op&0xcf)===0xc1||(op&0xcf)===0xc5){const p=['BC','DE','HL','AF'][(op>>4)&3];const push=!!(op&4);this.instruction=`${push?'PUSH':'POP'} ${p}`;if(push)this.internal(1,()=>this.push(this.getPair(p)),'push setup');else this.pop(v=>this.setPair(p,v));return;}
    if((op&0xc7)===0xc7){this.instruction=`RST ${hex(op&0x38)}`;this.internal(1,()=>this.push(this.reg.PC,()=>{this.reg.PC=op&0x38}),'restart setup');return;}
    switch (op) {
      case 0x00: break;
      case 0x02:case 0x12: {const p=op===2?'BC':'DE';this.instruction=`LD (${p}),A`;this.cycle('write',3,()=>this.getPair(p),()=>this.reg.A,null,'store A');break;}
      case 0x0a:case 0x1a: {const p=op===10?'BC':'DE';this.instruction=`LD A,(${p})`;this.cycle('read',3,()=>this.getPair(p),null,v=>{this.reg.A=v},'load A');break;}
      case 0x07:case 0x0f:case 0x17:case 0x1f: {const a=this.reg.A,right=!!(op&8),through=!!(op&16),carry=right?a&1:a>>7;const ins=[0x07,0x0f,0x17,0x1f].indexOf(op);this.instruction=['RLCA','RRCA','RLA','RRA'][ins];const incoming=through?this.reg.F&C:carry;this.reg.A=(right?a>>1|incoming<<7:a<<1|incoming)&BYTE;this.reg.F=(this.reg.F&(S|Z|P))|(this.reg.A&(Y|X))|carry;break;}
      case 0x08: this.instruction='EX AF,AF\'';for(const r of ['A','F'])[this.reg[r],this.alt[r]]=[this.alt[r],this.reg[r]];break;
      case 0x18:case 0x20:case 0x28:case 0x30:case 0x38: {const k=(op-0x20)>>3;this.instruction=op===0x18?'JR e':`JR ${condNames[k]},e`;this.imm(v=>{if(op===0x18||this.condition(k))this.internal(5,()=>{this.reg.PC=(this.reg.PC+(v<128?v:v-256))&WORD},'relative branch')});break;}
      case 0x22: this.instruction='LD (nn),HL';this.word(a=>{this.cycle('write',3,()=>a,()=>this.reg.L,null,'store low');this.cycle('write',3,()=>((a+1)&WORD),()=>this.reg.H,null,'store high')});break;
      case 0x2a: this.instruction='LD HL,(nn)';this.word(a=>{this.cycle('read',3,()=>a,null,v=>{this.reg.L=v},'load low');this.cycle('read',3,()=>((a+1)&WORD),null,v=>{this.reg.H=v},'load high')});break;
      case 0x27: {this.instruction='DAA';const old=this.reg.A,f=this.reg.F;let correction=0,carry=f&C;if((f&H)||(!(f&N)&&(old&15)>9))correction|=6;if(carry||(!(f&N)&&old>0x99)){correction|=0x60;carry=C}const a=(old+((f&N)?-correction:correction))&BYTE;this.reg.A=a;this.reg.F=szp(a)|(f&N)|((old^a)&16?H:0)|carry;break;}
      case 0x2f: this.instruction='CPL';this.reg.A^=BYTE;this.reg.F=(this.reg.F&(S|Z|P|C))|(this.reg.A&(Y|X))|H|N;break;
      case 0x37: this.instruction='SCF';this.reg.F=(this.reg.F&(S|Z|P))|(this.reg.A&(Y|X))|C;break;
      case 0x3f: this.instruction='CCF';this.reg.F=(this.reg.F&(S|Z|P))|(this.reg.A&(Y|X))|((this.reg.F&C)?H:C);break;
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
      case 0xc9: this.instruction='RET';this.pop(v=>{this.reg.PC=v});break;
      case 0xcb: this.prefix('CB',v=>this.decodeCB(v));break;
      case 0xdd:case 0xfd: {const p=op===0xdd?'IX':'IY';this.prefix(p,v=>this.decodeIndex(v,p));break;}
      case 0xd3: this.imm(port => this.cycle('io-write', 4, () => (this.reg.A << 8) | port, () => this.reg.A, null, 'output A')); break;
      case 0xd9: this.instruction='EXX';for(const r of ['B','C','D','E','H','L'])[this.reg[r],this.alt[r]]=[this.alt[r],this.reg[r]];break;
      case 0xdb: this.instruction='IN A,(n)';this.imm(port=>this.cycle('io-read',4,()=>this.reg.A<<8|port,null,v=>{this.reg.A=v},'input A'));break;
      case 0xe9: this.instruction='JP (HL)';this.reg.PC=this.HL;break;
      case 0xe3: this.exchangeStack('HL');break;
      case 0xeb: this.instruction='EX DE,HL';{const de=this.getPair('DE');this.setPair('DE',this.HL);this.HL=de;}break;
      case 0xed: this.prefix('ED',v=>this.decodeED(v));break;
      case 0xf3:case 0xfb: this.instruction=op===0xf3?'DI':'EI';this.reg.IFF1=this.reg.IFF2=op===0xfb?1:0;break;
      case 0xf9: this.instruction='LD SP,HL';this.internal(2,()=>{this.reg.SP=this.HL},'stack pointer update');break;
      default: this.fault = `Unsupported opcode 0x${hex(op)} at 0x${hex(this.instructionAddress, 4)}`;
    }
  }
  stepFast(){
    if(this.halted||this.fault)return false;
    if(!this.current){
      if(!this.queue.length){this.instructionAddress=this.reg.PC;this.instruction='FETCH';this.opcode=null;this.cycle('fetch',4,()=>this.reg.PC,null,null,'opcode fetch');}
      this.current=this.queue.shift();this.current.addr=this.current.address?this.current.address():null;this.current.val=this.current.value?this.current.value():null;
    }
    const c=this.current,p=++c.phase;this.ticks++;
    if(c.kind==='fetch'){
      if(p===3){this.opcode=this.bus.readFast(c.addr,false);this.regPCInc();this.reg.R=(this.reg.R&0x80)|((this.reg.R+1)&0x7f);}
      else if(p===4){if(c.done)c.done(this.opcode);else this.decode(this.opcode);}
    }else if(p===c.length){
      if(c.kind==='internal')c.done?.();
      else if(c.kind==='read'||c.kind==='io-read')c.done?.(this.bus.readFast(c.addr,c.kind==='io-read'));
      else{this.bus.writeFast(c.addr,c.val,c.kind==='io-write');c.done?.();}
    }
    if(p===c.length){this.current=null;if(this.queue.length===0&&!this.fault)this.instructions++;}
    return true;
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
      if(c.done)c.done(this.opcode);else this.decode(this.opcode);
      eventKind = 'refresh'; summary = `CPU dekodira instrukciju ${this.instruction}. Na sabirnici je signal osvježavanja memorije.`;
      why = 'Z80 koristi refresh ciklus za dinamičku memoriju. Naša SRAM memorija ga ne treba, ali signal je vidljiv.';
    } else if (c.kind === 'internal') {
      state = this.bus.drive({});
      eventKind = 'internal'; summary = `CPU interno obrađuje operaciju: ${c.label}.`;
      why = 'Za ovaj dio instrukcije ne treba pristup vanjskoj memoriji.';
      if (p === c.length) c.done?.();
    } else {
      const isRead = c.kind === 'fetch' || c.kind === 'read' || c.kind === 'io-read';
      const io = c.kind === 'io-write' || c.kind === 'io-read';
      const signals = c.kind === 'fetch' ? { M1: 0 } : {};
      if (p > 1) Object.assign(signals, io ? { IORQ: 0, [isRead?'RD':'WR']: 0 } : isRead ? { MREQ: 0, RD: 0 } : { MREQ: 0, WR: 0 });
      const atEnd = p === c.length;
      const sampleRead = isRead && p === (io ? 4 : 3);
      state = this.bus.drive({ address: c.addr, signals, data: isRead ? null : c.val, commitWrite: atEnd && !isRead, commitRead: sampleRead });
      if (p === 1) {
        eventKind = 'address'; summary = `CPU postavlja ${io ? 'I/O adresu' : 'adresu memorije'} ${loc} na adresnu sabirnicu.`;
        why = 'Adresa određuje kojoj memorijskoj lokaciji ili uređaju CPU želi pristupiti.';
      } else if (isRead) {
        eventKind = 'read'; const val = this.bus.sample();
        summary = `${state.target} daje podatak 0x${hex(val)} sa adrese ${loc}.${p === 3 ? ' Procesor ga preuzima.' : ''}`;
        why = c.kind === 'fetch' ? 'Procesor čita prvi bajt instrukcije da bi saznao koju operaciju treba izvršiti.' : 'Podatak je operand ili vrijednost potrebna instrukciji.';
        if (sampleRead) {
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
    return { tick: this.ticks, phase: c.kind.startsWith('io-') ? ['T1','T2','TW','T3'][p - 1] : `T${p}`, cycle: c.label,
      kind: eventKind, summary, why, state, cycleDone, instructionDone, instruction: this.instruction, address: this.instructionAddress };
  }
}

export class Computer {
  constructor(romImage, options = {}) {
    this.rom = new ROM(romImage, options.romSize ?? 0x4000); this.ram = new RAM(options.ramSize ?? 0x1000); this.terminal = new SerialOutput();
    this.bus = new BoardBus(this.rom, this.ram, this.terminal, options.decoder, options.devices, options.ports); this.cpu = new Z80(this.bus, options.stackTop); this.events = []; this.lastEvent = null;
  }
  reset() { this.ram.reset(); this.terminal.reset(); this.bus.idle(); this.cpu.reset(); this.events = []; this.lastEvent = null; }
  tick() {
    const e = this.cpu.step();
    if (e) { this.lastEvent = e; this.events.push(e); if (this.events.length > 160) this.events.shift(); }
    return e;
  }
  tickFast(){return this.cpu.stepFast();}
  stepCycle() { let e; do { e = this.tick(); } while (e && !e.cycleDone); return e; }
  stepInstruction() { let e; do { e = this.tick(); } while (e && !e.instructionDone && !this.cpu.fault); return e; }
  snapshot() {
    return { reg: { ...this.cpu.reg }, alt: {...this.cpu.alt}, ticks: this.cpu.ticks, instructions: this.cpu.instructions, opcode: this.cpu.opcode,
      instruction: this.cpu.instruction, instructionAddress: this.cpu.instructionAddress, halted: this.cpu.halted, fault: this.cpu.fault,
      bus: this.bus.state, event: this.lastEvent, text: this.terminal.text, ram: Array.from(this.ram.bytes.slice(0, 32)), trace: this.events.slice(-10) };
  }
}
