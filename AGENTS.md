# AGENTS.md

## Project mission

TWIN-80 is an original, educational dual-Z80 computer whose browser emulator is the reference for a later physical build. Read and follow PROJECT_SPEC.md before changes; architecture values are provisional until tested.

## Rules for coding agents

- Keep the simulation deterministic and testable. Each CPU must run real guest instructions with separate state; never implement guest graphics or game logic as a host shortcut.
- Model devices, pins, nets, memory and time explicitly at the level claimed by the feature. Do not fabricate live bus traces or signal states; label approximation and unsupported behaviors.
- Separate nominal virtual CPU clock rates from playback and rendering speed. Respect memory budgets and accurately report each CPU's memory.
- Start with a minimal single-CPU board and real executable ROM, then digital video, a second CPU and a realizable command bridge. Avoid trying to implement every feature in the first commit.
- Default UI is virtual monitor left, active board/components right, plain-language Live Explainer with optional technical details. Explain actual events and WHY they occur.
- Establish automated tests for CPU correctness, timing, device interfaces, reset, stepping, deterministic replay and command backpressure; run tests and report actual outcomes. Document all untested behavior. Do not claim real hardware compatibility until hardware tests.
- Prefer tested permissively licensed dependencies; review exact licenses before adding and retain attribution/notice files. Do not import proprietary game/ROM assets, source or copyrighted firmware. The project license is MIT for our original material; exceptions require explicit review.
- Keep docs, architecture decisions, tests and source in Git. Commit focused changes and preserve working behavior. No secrets or machine-specific credentials.
- Do not order physical parts, generate fabrication-ready outputs as if validated, or buy services before the user specifically authorizes Phase II.
- For benchmarks, state clock rates, workload, video mode, timing, memory use, communication cost and whether hardware or emulator. Avoid unsupported speed claims.

## Initial checkpoint

Phase I-A: deliver a tiny original ROM executing on one real Z80 core and a testable ROM/RAM board, plus a visible event trace. Document chosen core, build instructions, supported instructions and timing accuracy before expanding.
