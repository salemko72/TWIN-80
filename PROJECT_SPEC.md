# TWIN-80 — Project specification v0.1

Status: **proposed architecture; no hardware or performance claims are validated yet.**

## 1. Purpose and scope

Build an original, comprehensible 8-bit computer in software before spending money on physical hardware. It is both a working retro computer and an educational laboratory: a user can inspect a running program, slow the simulation, follow the actual movement of data across wires, and eventually use the same binary on a physical PCB.

The two goals are equally important: functional execution and truthful, accessible explanation. This is not a clone of a ZX Spectrum, Commodore 64 or any commercial game or operating system. Historical designs are technical references, not assets to copy.

### Non-negotiable constraints

- Both Z80 CPUs execute actual Z80 instructions using independent CPU state, with documented timing. No host-side implementation of a guest program's graphics or game logic.
- The browser host may schedule simulated hardware, decode video memory into pixels, present audio from simulated devices, and render instrument readings. Guest drawing algorithms, game logic, memory writes and protocol commands must run as guest instructions.
- Start with 4 KiB of main CPU RAM. Other memories are separate and must be accounted for explicitly rather than silently counted as free main memory.
- Prefer hardware concepts and parts plausible for the 1980s. A modern display adapter or debugging interface may be an explicit practical exception and must be documented.
- Real-time display and slow motion describe the same simulation state. Changing presentation speed must not change logical timing relations or guest results.
- Never present a synthetic animation as a live hardware measurement. Clearly label approximations and unsupported behavior.

## 2. Reference configuration (mutable design proposal)

| Resource | Phase I target |
|---|---|
| Main processor | Z80, nominal 4 MHz |
| Graphics processor | independent Z80, nominal 10 MHz; selectable rates |
| Main RAM | 4 KiB; expandable in later profiles |
| Main ROM | 16 KiB; original monitor and eventually BASIC |
| Graphics CPU ROM | proposed dedicated firmware ROM (size to be finalized) |
| Graphics CPU work RAM | proposed 2 KiB; separate budget, finalize after firmware design |
| Video memory | 16 KiB dedicated to graphics subsystem |
| Display | 256 × 192 pixel target; simple bitmap first |
| Communication | bounded command FIFO or hardware-realizable mailbox with status/handshake |
| Input | virtual keyboard, optionally serial input |
| Audio | optional guest-controlled sound generator; deferred until base computer works |

Each processor owns a separate address space and bus. No unarbitrated electrical connection of two actively driven buses. An explicit bridge/handshake or dual-port memory mediates communication. The nominal clock settings are exploratory; a physical implementation must validate actual part speed ratings and signal timing.

The first video controller can be an original simple scan-out device: reads VRAM only, generates display timing and pixel output, possibly blanking or arbitration. A logical pixel is not an instruction executed by the main CPU. For a linear monochrome 256×192 framebuffer, the minimum bitmap occupies 6,144 bytes; an optional 32×24 color-attribute map adds 768 bytes. Color rules, memory layout, palette and hardware implementation are our own provisional design. The web renderer merely visualizes this data. Do not silently use host graphics primitives for guest lines or polygons.

Potential later video profiles include a Motorola MC6847-style VDG or TMS9918A-style VDP, subject to verified datasheets, complexity and part availability. A Spectrum-specific ULA is not a procurement requirement. A programmable-logic or modern monitor adapter is a separately documented option, not a default architectural shortcut.

## 3. Virtual electronics model

A board is an explicit topology of component instances, ports/pins and connections. Separate model accuracy levels:

1. **Functional**: stateful memory, CPU and I/O behavior.
2. **Digital electrical**: logic levels 0, 1, high impedance (Z), and unknown/error (X); signal ownership, pin direction, transitions, address decoding, bus contention and timing. Component models expose their true state and events.
3. **Analog/physical** (later): selected pull resistors, RC reset/clock effects, voltage margins and signal integrity. Do not imply SPICE-level simulation of the entire board in Phase I.

Example component types: CPU, ROM, SRAM, address decoder, latch/FIFO, clock oscillator, timer, reset, logic gates, resistor/pull (digital approximation), capacitor (later analog model), VDG and keyboard. Wire/net connections explicitly identify pins and their sources/sinks.

Model high/low voltage levels symbolically at the digital tier. Detect unsupported floating or conflicting drivers; report unknown values and diagnostic events rather than inventing electrical results. For actual physical pin numbers identify the precise part and package; verify against Zilog or manufacturer datasheets.

The UI may eventually allow swapping supported modules and changing board connections. Start with a validated fixed reference board, not a general-purpose circuit editor.

Figure (conceptual): main Z80 ↔ main ROM/RAM; main Z80 ↔ command bridge ↔ graphics Z80 ↔ firmware/scratch/VRAM; VRAM ↔ video scan-out ↔ monitor. Each bus has explicit ownership and arbitration.

## 4. Scheduling, CPUs and timing

Use a deterministic scheduler with simulation time independent of wall-clock UI time. With nominal 4 and 10 MHz clocks, a common 20 MHz event grid is one possible integer scheduling baseline; use sufficient sub-cycle resolution to model every claimed transition. General clock settings require exact rational/integer time or a documented deterministic alternative.

Evaluate existing permissively licensed, tested Z80 cores first. A core exposing machine-cycle or T-state pin/bus events is strongly preferred. Otherwise implement/refactor a core or an explicit micro-operation layer; never fake missing pin events from end-of-instruction state. Record accuracy by CPU model and test coverage, including memory and I/O reads/writes, HALT, WAIT, RESET, interrupt modes, refresh and bus handover. Include documented instruction timing and relevant prefix behavior; document undocumented instructions/flags and unsupported edge cases honestly.

Run both CPUs independently under one scheduler with separately adjustable nominal clocks. No infinite waiting or unbounded FIFO growth; handle backpressure. Run/pause/reset, step chosen CPU or global time, and report what other devices do during a step. Distinguish one T-state from an entire machine cycle or instruction.

Use a separate emulation worker, batch execution in fast mode, and emit event/snapshot deltas at UI-appropriate rates. Deterministic replay should reproduce final state and trace. Preserve emulation correctness when throttling UI updates.

## 5. Memory maps and communication

Draft addresses, not a hardware commitment:

| Main CPU map | Range |
|---|---|
| ROM | 0x0000–0x3FFF (16 KiB) |
| Main RAM | 0x4000–0x4FFF (4 KiB) |
| Other address space | unmapped/reserved |

Graphics CPU map is independent; reserve room for its own firmware ROM, working RAM, and 16 KiB VRAM. I/O ports for bridge, status and keyboard are to be specified after reset/boot and contention design. Explicitly model unmapped address behavior. Later CP/M profiles need expanded RAM and a firmware/boot memory arrangement; do not claim CP/M support for the 4 KiB base computer.

Define a versioned binary command protocol. First commands: clear, point, line, status, synchronization; later sprite-like blits, text, and 3D geometry as guest software. Main CPU transmits parameters; graphics firmware consumes/validates them, reads/writes actual VRAM, and reports completion/error. No host drawing engine as a substitute for a second CPU. FIFO capacity, command widths, acknowledgement, overflow and raw bus timing must reflect a realizable hardware interface.

## 6. User experience

Desktop-first split layout: virtual 8-bit display on the left and live component/board/execution visualizer on the right. Under or alongside them, show a Live Explainer and controls. Keep the default view approachable, high contrast, and not overrun with tiny technical labels. Adapt to narrower screens with stacked panes.

### Core controls

- Run / pause / reset.
- Real-time and variable simulation playback rate, including visible slow motion.
- Step by T-state, machine cycle, instruction or meaningful hardware operation (e.g. memory read, command transfer).
- Select processor or component to inspect; adjust nominal CPU clock separately from playback rate.
- ROM/program loading and a guest keyboard; later integrated assembler and debugger, breakpoints and memory editor.
- One vs two CPU configuration switch using equivalent reference workload.

### Live Explainer (default: beginner)

Descriptions generated from actual simulator events and current state; a deterministic event-template system is sufficient. No AI or network service required for each event. Every explanation connects **what is happening** to **why**.

Example: “The processor requests the data at memory address 8192. RAM supplies the value so the next operation can use it.” Under technical details, expose address in hex/bin, data, signal/pin names, active-low states, direction, component ID, clock/timestamp and transition.

Three levels: beginner (plain language), advanced (signals/pins), engineering (waveforms/timing). Begin with the first level; a toggle reveals the others without losing simulator state.

### Diagnostics

Registers and flags, both buses, RAM/ROM/VRAM viewer, instruction disassembly, clock rate/elapsed simulated t-states, active wires, component pinout, logic analyzer and event history. Later add waveform cursor, deterministic replay and controlled fault injection/board editing. Traces must come from the same state as the executed CPU and display. Label sample/mock screens distinctly until connected to real simulation.

## 7. Software and demonstration

- Write an original minimal ROM monitor first, then an optional BASIC interpreter (audit any reused interpreter license). For first boot, use a small test ROM compiled with a Z80 assembler.
- Ship original diagnostic programs: memory test, text/bitmap test, line-drawing firmware, CPU handshake and a rotating generic wireframe object.
- Later make an original 3D space-trading/exploration game with independently created content and Z80 machine code. Use established generic techniques such as fixed-point transforms, clipping and integer rasterization. Historical games can be studied as references; do not port their protected source, names, assets or recognizable content into this project.
- Benchmark one CPU directly driving equivalent video vs two CPUs using an actual command bridge, holding clocks/memory mode/workload constant where feasible. Report both matched-clock and proposed-config results separately. Measure correctness, frame updates, time per workload, dropped commands, bridge overhead, each CPU's cycles and memory use. Never claim a 1.5× or 2× speedup without measurements.

## 8. Implementation structure (suggested)

TypeScript browser app, modular hardware and scheduler library, Web Worker simulation service, Canvas or equivalent for raw framebuffer visualization, versioned event types and automated tests. Prefer a simple bundler/build tool and minimal dependencies. Offline/local execution should be possible with no backend. Keep UI separate from hardware state and keep guest binaries reproducible from source. Web Audio may later represent an explicitly modeled sound chip, not required for Phase I.

Logical directories: src/core (scheduler/net/pins), src/devices (components), src/boards (topologies), src/worker (runtime), src/ui (viewer/explainer), firmware (assembly), tests (conformance, integration, benchmark), docs (datasheets/architecture records). Adjust this layout after a real implementation review.

## 9. Phased delivery and acceptance gates

### I-A: minimal board
- Establish the repository, test runner and component/scheduler interfaces.
- One genuine Z80 core + ROM/RAM + decoder; boot a tiny original test ROM.
- Verify instructions, memory writes, read-only ROM, reset, trace correctness and logical stepping. No fake animated state.
- Display a component board and semantic Live Explainer for real execution. Preserve state across run/pause/step.

### I-B: video and second CPU
- Define scan-out/VRAM layout and implement an original simple video device.
- Connect the second Z80 via explicit bridge; load graphics firmware.
- Main CPU sends a draw command, second CPU executes machine code writing VRAM, monitor shows the result. Reproduce via trace and validate FIFO backpressure.
- Test matched-clock single vs dual configurations. Document any limitations.

### I-C: usable education environment
- Complete split-monitor layout, memory/register inspectors, adjustable playback, descriptive and engineering explanations.
- Add debugger and program loading; implement basic assembler pipeline and guest ROM monitor/BASIC as feasible.
- Add timed diagnostics and original rotating wireframe demo; benchmark and report measured results.
- Test deterministic reset/replay, unsupported signals, different timing rates, UI responsiveness and no network requirement for local execution.

### II: physical board (only after I-B/I-C evidence)
- Freeze a tested topology and protocol, compare against actual part datasheets, derive electrical schematic with power, decoupling, reset, clock and bus safety.
- Validate timing and voltage compatibility before buying components. Use parts with confirmed availability, package/pinout, genuine stock where possible; compare video options and contemporary display adapters.
- Produce schematic, BOM, PCB, firmware and bring-up checklist. Test incrementally: power/reset/clock, main CPU ROM/RAM, bridge, second CPU, VRAM/video. Run identical binaries on simulator and board to compare traces/results.
- Expand only after hardware baseline is verified (larger RAM, storage, CP/M, audio, additional peripherals). No purchase or PCB fabrication in Phase I.

## 10. Reference reading and licensing

- Zilog Z80 CPU User Manual: https://www.zilog.com/docs/z80/z80cpu_um.pdf
- TMS9918A-family manufacturer datasheet mirror: https://peacockmedia.software/tms/TMS9918datasheet.pdf
- Motorola MC6847 datasheet mirror: https://people.ece.cornell.edu/land/courses/ece4760/ideas/mc6847.pdf
- Historical dual-CPU design study (BBC Micro/6502 Tube): https://elite.bbcelite.com/deep_dives/6502sp_tube_communication.html (read for architecture; not a source-code or asset import).
- This project's original material is MIT-licensed. Audit dependencies, test ROMs and firmware before incorporation; retain original notices and verify redistribution rights. A public repository is not proof that third-party material is freely reusable.

## 11. Open engineering questions

Exact Z80 core and license; T-state fidelity and electrical model scope; optimal memory map and ROM/scratch budgets; bridge protocol and port decoding; simple VDG implementation versus historical parts; refresh/arbitration and display output; keyboard/audio/storage choices; performance on mobile browsers, and eventual physical component sourcing. Revisit these via short architecture decision records backed by measurements.
