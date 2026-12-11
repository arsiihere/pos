/// <reference types="node" />
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Staff, type HubCtx } from "./api";
import {
  OWNER,
  PEOPLE,
  PORTS,
  QA,
  SLIPS,
  pinOf,
  readJson,
  SCENARIO_FILE,
  setupState,
  sleep,
} from "./env";
import { hubSqlite } from "./hubdb";

// QA-only smoke check (`qa.sh smoke`, after `rush`): every person signs in with their PIN on their own device, a listed
// device refuses someone not on its list, the desk lists hold the scenario's bills, no running-late alert sits on a
// paid bill, and a reprint lands as a slip file. Reads only; the one write is the reprint (a real PrintBillDocument).

const st = setupState();
const ctx: HubCtx = {
  base: `http://127.0.0.1:${PORTS.hub}`,
  tenant_id: st.tenant_id,
  branch_id: st.branch_id,
};
const dev = (key: string) => ({
  token: st.devices[key]!.token,
  device_id: st.devices[key]!.device_id,
});
const staff = (name: string, device: string) =>
  new Staff(ctx, name, st.staff[name]!, pinOf(name), dev(device));
let bad = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) bad += 1;
};

const HOME: Record<string, string> = {
  Arsalan: "counter2",
  Imran: "imranPhone",
  Nadia: "counter2",
  Sana: "counter1",
  Ali: "counter2",
  Zain: "counter2",
  Bilal: "tablet1",
  Owais: "tablet2",
  Kashif: "passTablet", // QA22: the Pass role (was missing: smoke stopped at Kashif)
};

async function main(): Promise<void> {
  for (const name of [OWNER.name, ...PEOPLE.map((p) => p.name)]) {
    const s = staff(name, HOME[name]!);
    const r = await s.signIn().then(
      () => true,
      (e: Error) => (console.log(`     ${e.message}`), false),
    );
    check(r, `${name} signs in with the PIN on ${HOME[name]}`);
    if (r) await s.logout();
  }
  for (const [name, device] of [
    ["Bilal", "counter2"], // QA17-22: Sana is listed on Counter 2 now
    ["Bilal", "imranPhone"],
    ["Sana", "tablet1"],
    ["Imran", "tablet2"],
  ] as const) {
    const r = await staff(name, device)
      .signIn()
      .then(
        () => true,
        () => false,
      );
    check(!r, `${name} is refused on ${device} (a listed device)`);
  }
  for (const name of ["Bilal", "Ali"]) {
    const r = await staff(name, "counter1")
      .signIn()
      .then(
        async (s) => (await s.logout(), true),
        () => false,
      );
    check(r, `${name} signs in on Counter 1 (shared kiosk)`);
  }

  const sana = await staff("Sana", "counter1").signIn();
  const open = await sana.query<unknown>("open-bills");
  const today = await sana.query<unknown>("bills-today");
  const count = (x: unknown): number =>
    Array.isArray(x)
      ? x.length
      : (Object.values(x as object).find(Array.isArray)?.length ?? 0);
  check(count(open) > 0, `To pay has bills (${count(open)})`);
  check(count(today) > 0, `Paid today has bills (${count(today)})`);

  const imran = await staff("Imran", "imranPhone").signIn();
  const verify = await imran.query<unknown>("to-verify");
  check(count(verify) === 3, `To verify has 3 (${count(verify)})`);
  const asks = await imran.query<unknown>("requests-to-answer");
  check(
    count(asks) >= 2,
    `Imran's phone has the void + discount to answer (${count(asks)})`,
  );
  // Imran's phone can approve: he answers the first open request with his PIN (a real AnswerRequest; run `rush` after
  // smoke to have both requests waiting again)
  const { requests } = asks as {
    requests: Array<{ alert_id: string; state?: string | null; can_answer: boolean; answers?: string[]; title?: string }>;
  };
  const first = requests.find((x) => x.can_answer && (x.state ?? "open") === "open");
  const approved =
    first !== undefined &&
    (await imran
      .ok("AnswerRequest", {
        alert_id: first.alert_id,
        decision: (first.answers ?? []).includes("accept") ? "accept" : "approve",
        method: "pin",
        pin: pinOf("Imran"),
      })
      .then(
        () => true,
        (e: Error) => (console.log(`     ${e.message}`), false),
      ));
  check(approved, `Imran approves a request on his own phone with his PIN`);
  await imran.logout();

  // no unsent kitchen lines on a bill-asked (or eating) dine-in table: its food was made (QA2 R2-34)
  const scenBills = readJson<{ bills: Array<{ label: string; kind: string; state: string; ref: Record<string, string> }> }>(SCENARIO_FILE).bills;
  const unsent: string[] = [];
  for (const b of scenBills.filter((x) => x.kind === 'dine-in' && !x.state.startsWith('paid'))) {
    const [k, v] = Object.entries(b.ref)[0]!;
    const view = await sana.query<{ blocks: Array<{ reason?: string; code?: string }> }>(`bill?${k}=${encodeURIComponent(v)}`);
    if (view.blocks.some((x) => (x.reason ?? x.code) === 'unsent_items')) unsent.push(b.label);
  }
  check(unsent.length === 0, `no unsent kitchen lines on bill-asked / eating tables${unsent.length > 0 ? ` (unsent: ${unsent.join(', ')})` : ''}`);

  // no running-late alert on a paid bill: open late alerts whose table / key belongs to a closed bill
  const db = hubSqlite();
  try {
    const cols = (
      db.prepare(`PRAGMA table_info(alerts)`).all() as Array<{ name: string }>
    ).map((c) => c.name);
    const late = db
      .prepare(
        `SELECT * FROM alerts WHERE kind LIKE '%late%'${cols.includes("closed_at") ? " AND closed_at IS NULL" : ""}`,
      )
      .all() as Array<Record<string, unknown>>;
    const paid = readJson<{
      bills: Array<{ label: string; state: string; order_ids: string[] }>;
    }>(SCENARIO_FILE).bills.filter((b) => b.state.startsWith("paid"));
    const paidIds = new Set(paid.flatMap((b) => b.order_ids));
    const onPaid = late.filter((a) =>
      [...paidIds].some((id) => JSON.stringify(a).includes(id)),
    );
    check(
      onPaid.length === 0,
      `no running-late alert on a paid bill (${late.length} late alerts open, ${onPaid.length} on paid bills)`,
    );
  } finally {
    db.close();
  }

  // a reprint lands as a slip file (T1's receipt; prints on the USB printer when one is set up)
  const before = new Set(existsSync(SLIPS) ? readdirSync(SLIPS) : []);
  const t1 = readJson<{
    bills: Array<{ label: string; ref: Record<string, string> }>;
  }>(SCENARIO_FILE).bills.find((b) => b.label === "T1")!;
  const [k, v] = Object.entries(t1.ref)[0]!;
  const bill = await sana.query<{
    bill_id: string;
    splits: Array<{ invoice: { invoice_id: string } | null }>;
  }>(`bill?${k}=${encodeURIComponent(v)}`);
  await sana.ok("PrintBillDocument", {
    doc: "receipt",
    ref_id: bill.splits[0]!.invoice!.invoice_id,
  });
  let added: string[] = [];
  for (let t = 0; t < 20 && added.length === 0; t += 1) {
    await sleep(500);
    added = readdirSync(SLIPS).filter((f) => !before.has(f));
  }
  check(
    added.length > 0,
    `a reprint writes a slip file (${added.join(", ") || "none"})`,
  );
  await sana.logout();

  // dump-slips.sh: every slip, oldest first, one "===== <file>" header each
  const said = execFileSync(join(QA, 'dump-slips.sh'), { encoding: 'utf8' });
  const dump = readFileSync(join(QA, 'slips-all.txt'), 'utf8');
  const headers = dump.split('\n').filter((l) => l.startsWith('===== ')).length;
  check(headers === readdirSync(SLIPS).filter((f) => f.endsWith('.txt')).length && dump.includes(added[0] ?? '\u0000'), `dump-slips.sh writes every slip (${said.trim()})`);
  console.log(bad === 0 ? "smoke: all ok" : `smoke: ${bad} failed`);
  process.exit(bad === 0 ? 0 : 1);
}
main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
