// Health admin: every Trace it report with who sent it; approve it, mark it fixed or delete it.
import { $, canRun } from "./core.js";
import { mountTrace } from "./trace.js";

export async function initTraceAdmin(club, profile, mount, onChange) {
  if (!canRun(profile, club, "trace")) return;
  mount.innerHTML = `<section class="panel" id="trace-admin"></section>`;
  await mountTrace($("#trace-admin"), { club, profile, isAdmin: true, onChange });
  if (location.hash === "#trace-admin") $("#trace-admin").scrollIntoView();
}
