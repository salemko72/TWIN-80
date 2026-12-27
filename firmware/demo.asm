; Original TWIN-80 Phase I-A diagnostic ROM, assembled by src/demo.mjs.
; Port 0x00 is a low-byte decoded serial display sink, not a video chip.
; The banner is descriptive; RAM pass/fail is validated independently by tests.
        ORG 0
        LD HL,message
        LD B,message_end-message
loop:   LD A,(HL)
        OUT (0),A
        INC HL
        DJNZ loop
        LD A,42
        LD (4000h),A
        LD A,(4000h)
        HALT
message:
        DB 'TWIN-80',10,10
        DB 'Z80 / ROM / RAM ONLINE',10
        DB '4K SYSTEM RAM',10
        DB 'RUNNING GUEST CODE',10,10
        DB 'RAM PROBE FOLLOWS...',10
message_end:
