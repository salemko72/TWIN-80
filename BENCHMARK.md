# Matched reference rasterizer benchmark

Run `npm run benchmark`. This script runs the same original command list and same guest rasterizer on one CPU directly mapped to VRAM, then on two processors connected by a bounded FIFO. It requires identical complete 16 KiB VRAM SHA-256 hashes and reports virtual time, host wall time, instruction T-states and byte counts.

## Measured 0.3 results

Workload: 256×192 monochrome bitmap, 104 command bytes (clear, original wireframe lines, point and END), 7,702 guest VRAM writes. All three configurations produced identical VRAM byte-for-byte: SHA-256 `9ce59eaf7725a52422112ccb1e825ea1bce9a2b3724aa775235cc9a46063e052`.

| Configuration | CPU 1 (MHz) | CPU 2 (MHz) | CPU 1 T-states | CPU 2 T-states | Virtual ms | Relative to single |
|---|---:|---:|---:|---:|---:|---:|
| Single direct VRAM | 4 | — | 998,848 | — | 249.712 | 1.000× |
| Dual FIFO | 4 | 4 | 1,000,060 | 999,416 | 250.015 | 0.999× |
| Dual FIFO | 4 | 10 | 401,350 | 1,001,756 | 100.3375 | 2.489× |

Dual cases have an additional 2 KiB graphics scratch RAM (total work RAM 6 KiB versus 4 KiB), in addition to 16 KiB VRAM. Both use the same pixel and line routines. The single case reads command parameters directly from its own guest ROM; the dual case transfers them over 16-byte FIFO and prints terminal messages. Both dual runs had zero overflows/underflows. Host elapsed times in this run were 622, 2743 and 2014 ms respectively; they are machine/load-dependent and are not hardware throughput figures.

### Interpretation

At equal processor clocks, this purely graphics workload takes practically the same virtual time. A 10 MHz graphics CPU yields about a 2.49× reduction in virtual completion time vs a 4 MHz single CPU, primarily from the clock ratio. CPU 1 spends most of its time polling while the FIFO is full or awaiting the final ACK; the current workload does not exploit that CPU for other useful work. A realistic asynchronous game benchmark must run independent useful main-CPU work and measure actual available cycles, latency, and throughput. No claim that two Z80s automatically double performance, or that physical hardware reaches the nominal clocks.
