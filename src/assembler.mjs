// Small educational source assembler; intentionally not a full macro assembler.
import { Assembler } from './firmware.mjs?v=0.4.1';
const registers=['B','C','D','E','H','L','(HL)','A'];
const pairs=['BC','DE','HL','SP'];
const conditions=['NZ','Z','NC','C','PO','PE','P','M'];
const simple={NOP:[0],HALT:[0x76],RET:[0xc9],DI:[0xf3],EI:[0xfb],EXX:[0xd9],CPL:[0x2f],SCF:[0x37],CCF:[0x3f],DAA:[0x27],RLCA:[7],RRCA:[15],RLA:[23],RRA:[31],LDI:[0xed,0xa0],LDIR:[0xed,0xb0],LDD:[0xed,0xa8],LDDR:[0xed,0xb8],CPI:[0xed,0xa1],CPIR:[0xed,0xb1],CPD:[0xed,0xa9],CPDR:[0xed,0xb9]};
function num(text){const s=text.trim();if(/^[-+]?\d+$/.test(s))return Number(s);if(/^0x[0-9a-f]+$/i.test(s))return parseInt(s.slice(2),16);if(/^\$[0-9a-f]+$/i.test(s))return parseInt(s.slice(1),16);if(/^[0-9a-f]+h$/i.test(s))return parseInt(s.slice(0,-1),16);return null;}
const labelName=s=>{if(!/^[A-Z_][A-Z0-9_]*$/i.test(s))throw new Error(`Invalid label or number: ${s}`);return s.toUpperCase();};
const val=(s,min,max)=>{const n=num(s);if(n==null||n<min||n>max||!Number.isInteger(n))throw new Error(`Value outside ${min}–${max}: ${s}`);return n;};
const mem=s=>s.startsWith('(')&&s.endsWith(')');
export function assemble(text){const a=new Assembler();let line=0;const address=(op,s)=>{const n=num(s);if(n!=null){if(n<0||n>65535)throw new Error('Address outside 16-bit range');a.addr(op,n);}else a.addr(op,labelName(s));};
  try{for(const raw of text.split(/\r?\n/)){line++;let src=raw.replace(/;.*$/,'').trim();if(!src)continue;const label=src.match(/^([a-z_][\w]*):\s*/i);if(label){a.label(label[1].toUpperCase());src=src.slice(label[0].length).trim();if(!src)continue;}const match=src.match(/^(\w+)\s*(.*)$/);if(!match)throw new Error('Invalid statement');const op=match[1].toUpperCase(),args=match[2].split(',').map(s=>s.trim().toUpperCase()),[x,y]=args;
    if(op==='ORG'){if(val(x,0,0)!==0||a.code.length)throw new Error('Only ORG 0 before code supported');continue;}
    if(op==='DB'){for(const s of args)a.emit(val(s,0,255));continue;}
    if(simple[op]&&!x){a.emit(...simple[op]);continue;}
    if(op==='LD'){const r=registers.indexOf(x),s=registers.indexOf(y),p=pairs.indexOf(x);if(r>=0&&s>=0&&!(r===6&&s===6)){a.emit(0x40|r<<3|s);continue;}if(r>=0&&!mem(y)){a.emit(6|r<<3,val(y,0,255));continue;}if(p>=0&&!mem(y)){address(1|p<<4,y);continue;}if(x==='A'&&mem(y)){address(0x3a,y.slice(1,-1));continue;}if(mem(x)&&y==='A'){address(0x32,x.slice(1,-1));continue;}if(x==='HL'&&mem(y)){address(0x2a,y.slice(1,-1));continue;}if(mem(x)&&y==='HL'){address(0x22,x.slice(1,-1));continue;}}
    if(op==='INC'||op==='DEC'){const r=registers.indexOf(x),p=pairs.indexOf(x);if(r>=0){a.emit((op==='INC'?4:5)|r<<3);continue;}if(p>=0){a.emit((op==='INC'?3:11)|p<<4);continue;}}
    const alu=['ADD','ADC','SUB','SBC','AND','XOR','OR','CP'].indexOf(op);if(alu>=0){const operand=y??x;const r=registers.indexOf(operand);if(op==='ADD'&&x==='HL'&&pairs.includes(y)){a.emit(9|pairs.indexOf(y)<<4);continue;}if(y&&x!=='A')throw new Error('Expected A as destination');if(r>=0)a.emit(0x80|alu<<3|r);else a.emit(0xc6|alu<<3,val(operand,0,255));continue;}
    if(op==='JP'||op==='CALL'){if(op==='JP'&&x==='(HL)'){a.emit(0xe9);continue;}if(y){const k=conditions.indexOf(x);if(k<0)throw new Error('Invalid condition');address((op==='JP'?0xc2:0xc4)|k<<3,y);}else address(op==='JP'?0xc3:0xcd,x);continue;}
    if(op==='RET'&&x){const k=conditions.indexOf(x);if(k<0)throw new Error('Invalid condition');a.emit(0xc0|k<<3);continue;}
    if(op==='JR'||op==='DJNZ'){const k=conditions.indexOf(x);if(op==='JR'&&y&&(k<0||k>3))throw new Error('JR requires NZ/Z/NC/C');const code=op==='DJNZ'?0x10:y?0x20|k<<3:0x18;const target=y??x;const n=num(target);if(n!=null){a.emit(code,val(String(n-a.code.length-2),-128,127)&255);}else a.rel(code,labelName(target));continue;}
    if(op==='PUSH'||op==='POP'){const p=['BC','DE','HL','AF'].indexOf(x);if(p<0)throw new Error('Invalid register pair');a.emit((op==='PUSH'?0xc5:0xc1)|p<<4);continue;}
    if(op==='OUT'&&mem(x)&&y==='A'){a.emit(0xd3,val(x.slice(1,-1),0,255));continue;}
    if(op==='IN'&&x==='A'&&mem(y)){a.emit(0xdb,val(y.slice(1,-1),0,255));continue;}
    if(['BIT','RES','SET'].includes(op)&&registers.includes(y)){a.emit(0xcb,(['BIT','RES','SET'].indexOf(op)+1)<<6|val(x,0,7)<<3|registers.indexOf(y));continue;}
    if(['RLC','RRC','RL','RR','SLA','SRA','SLL','SRL'].includes(op)&&registers.includes(x)){a.emit(0xcb,['RLC','RRC','RL','RR','SLA','SRA','SLL','SRL'].indexOf(op)<<3|registers.indexOf(x));continue;}
    throw new Error(`Unsupported statement: ${src}`);
  }const bytes=a.finish();if(!bytes.length||bytes.length>16384)throw new Error('ROM length must be 1–16384 bytes');return bytes;}catch(e){throw new Error(`Line ${line}: ${e.message}`);}}
