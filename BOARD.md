# TWIN-80 reference virtual board 0.2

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
| FF | none | END: ACK A5h, HALT graphics CPU |

Unknown opcode writes E1h to ACK and halts graphics CPU. Invalid LINE bounds writes E2h and returns to dispatcher. END overwrites ACK, so do not treat A5h alone as proof every prior command was valid; this is a provisional single-byte status latch, not a robust per-command reporting protocol. Main firmware polls for DONE then prints completion and HALTs. Main ROM contains the static list of original geometry coordinates; GPU calculates actual pixels. No host-side line routine.

## Execution time

Virtual grid 20 MHz, period 5 grid units for main (4 MHz), 2 for graphics (10 MHz), selectable graphics period 4, 5 or 10 (5, 4, 2 MHz). At coincident events, CPU 1 precedes CPU 2. Changing playback rate never changes this ordering. A selected CPU step advances the other CPU through intervening events. A global step advances the next scheduler event (one or both CPUs). HALT currently stops that CPU permanently until reset, unlike the full Z80 refresh/interrupt behavior. Nominal clock is not a browser throughput promise.

## Observed initial diagnostic

Default command stream: 104 bytes, all transferred, FIFO peak 16, no overflow/underflow; 7,702 VRAM writes, 1,535 changed bytes. Both CPUs halted without a fault at 2,006,600 grid units (100.33 ms of modeled time). This is an emulator measurement of this workload only, not a real hardware or speedup claim.
