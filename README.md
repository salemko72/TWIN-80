# TWIN-80

**An original dual-Z80 8-bit computer, browser-based emulator, and interactive electronics laboratory.**

TWIN-80 starts as a virtual computer that can be slowed down until a single processor T-state is visible. The long-term aim is to build a physical, solderable computer that runs the same machine code as the simulator.

## Phase I-A — first executable prototype (0.1.0)

The browser runs an original Z80 diagnostic ROM through a partial instruction decoder in a Web Worker. ROM, RAM, address decoding and terminal output are separate digital components; their displayed activity comes from the simulated bus. The board has 16 KiB ROM at `0000–3FFF`, 4 KiB RAM at `4000–4FFF`, and a low-byte-decoded terminal at I/O port `00`. The ROM prints its banner using guest `OUT` instructions, writes `2A` to RAM and reads it back before HALT.

### Run locally

With Node.js 20+ installed:

```sh
npm test
npm start
```

Open `http://127.0.0.1:4173`. No npm dependencies or build step. The static app also works with an HTTPS static host such as GitHub Pages (publish branch `main`, folder `/ (root)`).

### What this prototype actually implements

- Run, pause, reset, and step one T-state, modeled machine cycle, or instruction.
- A speed control from 1 T-state/s to a nominal 4 MHz target, with measured execution rate. Full-speed real-time performance is not guaranteed.
- Live component activity, registers, physical-bus-width data/address representations, plain-language explanations in Bosnian, logic signal snapshots, and trace.
- 20 opcode forms: `NOP`, `LD r,n` (A/B/C/D/E/H/L), `LD HL,nn`, `INC HL`, `DJNZ`, `LD (nn),A`, `LD (HL),n`, `LD A,(nn)`, `LD (HL),A`, `LD A,(HL)`, `XOR A`, `JP nn`, `OUT (n),A`, `HALT`.
- Nine automated core tests, including the guest ROM, RAM, timing totals, bus activity, open bus, reset and fault behavior.

### Limitations

This is not yet a complete Z80 emulator. Unsupported opcodes stop explicitly. Prefixes, interrupts, full flags, alternative registers, precise pin transitions, and interrupt-driven HALT resume are not implemented. Bus states are functional whole-T-state snapshots; they are not electrical waveforms or validated pin timing. The screen is a diagnostic text sink, not a graphics processor. CPU 2, VRAM and graphic raster generation are planned, not present. The ROM is emitted as machine-code bytes in `src/demo.mjs`; its equivalent readable assembly is in `firmware/demo.asm`.

## Architecture and roadmap

- Two independently executing Z80 processors: a main CPU and a programmable graphics coprocessor.
- Small, explicit memory budgets and period-plausible hardware.
- A virtual monitor beside a live view of components, wiring, memory and signal activity.
- An interchangeable video subsystem and reproducible benchmarks for single- vs dual-CPU configurations.

Read [PROJECT_SPEC.md](PROJECT_SPEC.md) for the architecture, milestones and acceptance criteria. Development conventions are in [AGENTS.md](AGENTS.md).

## License

MIT. Third-party components retain their own licenses; every included dependency must be audited and attributed. No proprietary ROM, game, artwork or firmware is bundled.

## Contributing

Contributions are welcome. Please prefer reproducible tests and clearly distinguish simulation accuracy from hardware assumptions.
