// ⚠️ 12 v1.3 (§11 task 1d): the delivery module. Imported statically by server.ts, so its alert kinds and audit maps
// are defined at module load — before boot builds and replays the projections (01d P-8; 04's sealed audit table).
import './kinds.js';
import './audit-map.js';
