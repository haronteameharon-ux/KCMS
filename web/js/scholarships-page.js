// The school's Scholarships page. Every club admin posts for their own club and
// the school admin for any club or the whole school (the rules are in
// supabase/sql/21_other_clubs_scholarships.sql). The list itself is in girls.js.
import { sb, $, requireUser, renderShell, showError, toast } from "./core.js";
import { showScholarships } from "./girls.js";
import { remove } from "./media.js";

const profile = await requireUser(), box = $("#scholarships"), school = profile.kind === "school_admin", admin = school || profile.kind === "club_admin";
const club = profile.kind === "club_admin" ? (await sb.from("clubs").select("*").eq("id", profile.club_id).maybeSingle()).data : null;
renderShell(profile, { active: "scholarships", crumbs: ["Scholarships"], club });

const ctx = { profile };
const draw = async () => {
  if (admin) ctx.post.counts = new Map(((await sb.rpc("scholarship_save_counts", { cid: null })).data ?? []).map((c) => [c.scholarship_id, Number(c.saves)]));
  await showScholarships(box, ctx, "page");
};
if (admin) {
  const [form, clubs] = await Promise.all([import("./club-admin-girls.js"), school ? sb.from("clubs").select("id, name, is_other").order("is_other").order("sort_order").order("name") : { data: [] }]);
  await form.initScholarshipPost(club, profile);
  const page = { clubs: clubs.data ?? [], done: draw };
  ctx.post = {
    counts: new Map(),
    may: (s) => school || s.club_id === club?.id,
    create: () => form.scholarshipDialog(null, "scholarship", page),
    edit: (s) => form.scholarshipDialog(s, "scholarship", page),
    remove: async (s) => {
      if (!confirm(`Delete "${s.title}"? Students who saved it will lose it.`)) return;
      const { error } = await sb.from("scholarships").delete().eq("id", s.id);
      if (error) return showError(error);
      await remove([s.photo_path, s.photo_thumb_path]).catch(() => {});
      toast("Deleted"); draw();
    },
  };
} else {
  const { data } = await sb.from("memberships").select("club_id").eq("user_id", profile.id).eq("status", "approved");
  ctx.mine = new Set((data ?? []).map((m) => m.club_id));
}
await draw();
