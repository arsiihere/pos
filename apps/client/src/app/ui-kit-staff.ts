// 01d staff entry only: the Pulse staff layer (root .pu). Not part of ui-kit.ts, which loads for every entry.
import '../../../../packages/ui-kit/tokens.css';
import '../../../../packages/ui-kit/components/pulse-staff.css';
import '../../../../packages/ui-kit/components/pulse-02.css';
import '../../../../packages/ui-kit/components/pulse-03.css';
// IR-18b (lane P, P2): the Pass's portrait column and skeleton sizes, and the KDS rows of a takeover section
import '../../../../packages/ui-kit/components/kds-03-additions.css';
// ⚠️ 03b v1.0.45 KR3: the Pass redesign round 3, right after the 03 layer it builds on (scoped to .pc--r3 /
// .pstrip--r3 / .staff--pass; the 04 layers and Q-73's staff-02-additions keep their places at the end)
import '../../../../packages/ui-kit/components/pass-r3.css';
// 04 (VU1 / VU2): voids, pending void, approver card and audit log layer, after pulse-02 (handoff 04 O7)
import '../../../../packages/ui-kit/components/pulse-04.css';
// lane VU1: the 04 frames' inline layout as classes (pulse-04.css stays a byte copy)
import '../../../../packages/ui-kit/components/pulse-04-additions.css';
// 04 VU2 (Audit log, 04-S03): VU2's additions, after VU1's pulse-04.css (which holds the frames' audit rules)
import '../../../../packages/ui-kit/components/pulse-04-audit.css';
// Q-73: the five-tab phone bar (handoff files are byte copies, so 02 additions live here)
import '../../../../packages/ui-kit/components/staff-02-additions.css';
// 03b v1.0.55 KR4: the kitchen round, last (one allergy look on every screen)
import '../../../../packages/ui-kit/components/kitchen-round.css';
