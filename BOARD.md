# TWIN-80 reference virtual board 0.4

This revision is a functional digital design proposal, not a tested electrical schematic. Both CPUs execute actual guest code. No graphics drawing is implemented in the host; host scan-out converts bytes to pixels.

## Independent buses

| Address range | CPU 1 | CPU 2 |
|---|---|---|
| 0000–3FFF | 16 KiB ROM | 16 KiB ROM |
| 4000–47FF | first 2 KiB main RAM | 2 KiB scratch RAM |
| 4800–4FFF | second 2 KiB main RAM | unmapped |
| 8000–BFFF | unmapped | 16 KiB VRAM |

Unmapped reads return FF with no active data driver. ROM writes are rejected. The stack initially points to 4FFF (CPU 1) and 47FF (CPU 2); guest software must deliberately establish its stack. Reset clears writable memories deterministically (not the undefined power-on state of physical SRAM).

## Video

Linear monochrome bitmap: 256 × 192; address `8000 + 32*y + floor(x/8)`, mask `80h >> (x & 7)`. First 6144 bytes visible, remaining 10240 reserved; scan-out is an independent read-only view, not a timed CRT waveform. Green/black display colors are browser presentation only.

## I/O (low byte decoded)

| Port | Main | Graphics |
|---|---|---|
| 00 | terminal output | separate terminal output (not used) |
| 10 | FIFO byte write | FIFO byte read |
| 11 | status: bit 0 not empty; bit 1 not full | same |
| 12 | ACK latch read | ACK latch write |
| 20 | ASCII keyboard byte | unmapped |
| 21 | keyboard status bit 0 nonempty | unmapped |

FIFO capacity 16 bytes. Poll status before reads/writes; full writes rejected/counted and empty reads return FF/counted. The read peek on early I/O T-states is non-destructive, consumption occurs at the modeled final read T-state. The keyboard buffer has 32 bytes. Data travels between independent buses only through these modeled device ports.

### Command stream (version 1)

| Byte | Followed by | Behavior |
|---|---|---|
| 01 | none | CLEAR: 6144 real CPU writes |
| 02 | x,y | PIXEL: set one bit (out-of-range y ignored) |
| 03 | x0,y0,x1,y1 | LINE: integer major-axis/error accumulator in machine code; reject y >= 192 |
| 05 | token | SYNC: copy token to ACK latch after previous commands have completed; keep running |
| FF | none | END: ACK A5h, HALT graphics CPU |

Unknown opcode writes E1h to ACK and halts graphics CPU. Invalid LINE bounds writes E2h and returns to dispatcher. END overwrites ACK, so do not treat A5h alone as proof every prior command was valid; this is a provisional single-byte status latch, not a robust per-command reporting protocol. Main firmware polls for DONE then prints completion and HALTs. Main ROM contains the static list of original geometry coordinates; GPU calculates actual pixels. No host-side line routine.

## Execution time

Virtual grid 20 MHz, period 5 grid units for main (4 MHz), 2 for graphics (10 MHz), selectable graphics period 4, 5 or 10 (5, 4, 2 MHz). At coincident events, CPU 1 precedes CPU 2. Changing playback rate never changes this ordering. A selected CPU step advances the other CPU through intervening events. A global step advances the next scheduler event (one or both CPUs). HALT currently stops that CPU permanently until reset, unlike the full Z80 refresh/interrupt behavior. Nominal clock is not a browser throughput promise.

## Observed initial diagnostic

Default command stream: 104 bytes, all transferred, FIFO peak 16, no overflow/underflow; 7,702 VRAM writes. Both CPUs halted without a fault at 100.3375 ms modeled time with the 0.3 firmware and 4/10 MHz clocks. See [BENCHMARK.md](BENCHMARK.md) for equivalent single/dual runs. This is not a real hardware measurement.

Pilot Lab sends CLEAR and four LINE commands per frame; SYNC uses alternating tokens 5Ah/5Bh to wait for the current frame. The interactive main CPU reads guest ASCII input through ports 20/21, changes x/y/direction in its actual RAM, then computes line endpoints. Q sends END and waits for ACK A5h. The keyboard decoder is byte-based, not a physical keyboard matrix. A custom dual ROM that never sends END may leave the graphics CPU polling indefinitely; pause/reset or write a proper END command.

The rotating cube program has eight vertices ±32, rotates around Y using a 16-entry integer sine/cosine table scaled to 32, computes x′ and z′ with signed guest byte operations, then projects orthographically to (128+x′, 96+y+z′/4). Vertices are stored as eight x/y pairs at 4010h–401Fh in CPU 1 RAM. CPU 1 emits twelve edge commands; CPU 2 draws the lines and acknowledges each frame. This is a simple fixed-point 3D demonstration, not a full perspective renderer. No host-side rotation or line geometry is generated at run time.

## DIP pinout and digital fidelity

The interactive 40-pin DIP view uses the Zilog Z80 CPU User Manual (UM008011-0816, Figure 3: https://www.zilog.com/docs/z80/um0080.pdf#page=19). A0–A15, D0–D7, M1, MREQ, IORQ, RD, WR, RFSH, and the functional HALT status are driven by the actual snapshot. Z means absence of an active logical driver in this model, not a validated electrical high-impedance claim for every physical pin. CLK, RESET, INT, NMI, WAIT, BUSRQ and BUSACK are not modeled as physical waveforms; their values are unmeasured. VCC and GND labels show nominal rails only.
