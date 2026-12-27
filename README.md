# TWIN-80

**An original dual-Z80 8-bit computer, browser-based emulator, and interactive electronics laboratory.**

TWIN-80 starts as a virtual computer that can be slowed down until a single processor clock cycle is visible. The long-term aim is to build a physical, solderable computer that runs the same machine code as the simulator.

## What makes it different?

- Two independently executing Z80 processors: a main CPU and a programmable graphics coprocessor.
- Small, explicit memory budgets and period-plausible hardware.
- A virtual monitor beside a live view of components, wiring, memory and signal activity.
- A plain-language **Live Explainer** that describes what the simulated hardware is actually doing.
- Instruction, machine-cycle and T-state stepping, independent clock configuration, and real-time execution.
- An interchangeable video subsystem and reproducible benchmarks for single- vs dual-CPU configurations.

## Status

**Phase I — design and specification.** The emulator is not implemented yet. Clock speeds, memory maps, and the video implementation are provisional engineering targets rather than measured capabilities.

Read [PROJECT_SPEC.md](PROJECT_SPEC.md) for the architecture, milestones and acceptance criteria. Development conventions are in [AGENTS.md](AGENTS.md).

## License

MIT. Third-party components retain their own licenses; every included dependency must be audited and attributed. No proprietary ROM, game, artwork or firmware is bundled.

## Contributing

Contributions are welcome once the implementation is established. Please prefer reproducible tests and clearly distinguish simulation accuracy from hardware assumptions.
