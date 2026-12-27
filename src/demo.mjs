// Original diagnostic ROM. See firmware/demo.asm for the equivalent assembly.
export const banner = 'TWIN-80\n\nZ80 / ROM / RAM ONLINE\n4K SYSTEM RAM\nRUNNING GUEST CODE\n\nRAM PROBE FOLLOWS...\n';
export function makeDemoROM() {
  const msg = [...new TextEncoder().encode(banner)];
  const program = [
    0x21, 0x00, 0x00, // LD HL,message (patched below)
    0x06, msg.length, // LD B,length
    0x7e,              // loop: LD A,(HL)
    0xd3, 0x00,        // OUT (0),A
    0x23,              // INC HL
    0x10, 0xfa,        // DJNZ loop; relative to address 11
    0x3e, 0x2a,        // LD A,42
    0x32, 0x00, 0x40,  // LD (0x4000),A
    0x3a, 0x00, 0x40,  // LD A,(0x4000)
    0x76,              // HALT
  ];
  program[1] = program.length & 0xff; program[2] = program.length >> 8;
  return Uint8Array.from([...program, ...msg]);
}
