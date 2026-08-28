import { Capacitor } from "@capacitor/core";
import type { Session } from "@supabase/supabase-js";
import { openAuthBrowser } from "../capacitor-native";
import { supabase } from "./supabase";

export type LocationVisibility = "public" | "connections" | "hidden";
export type DbProfile = { id: string; username: string | null; display_name: string | null; avatar_path: string | null; bio: string | null; pronouns: string | null; link_url: string | null; banner_text: string | null; gender: string | null; institute_name: string | null; student_uin: string | null; department_name: string | null; identity_verified_at: string | null; staff_verified_at: string | null; campus_name: string | null; campus_address: string | null; campus_place_id: string | null; campus_latitude: number | null; campus_longitude: number | null; location_visibility: LocationVisibility | null; role: string; verification: "pending" | "verified" | "suspended" };
type DbAuthor = { username: string | null; display_name: string | null; institute_name?: string | null; avatar_path: string | null; role?: string | null; staff_verified_at?: string | null };
export type DbIssue = { id: string; public_ref: string; title: string; description: string; category: string; priority: "low" | "medium" | "high" | "urgent"; status: "reported" | "acknowledged" | "assigned" | "in_progress" | "fixed" | "resolved" | "reopened"; location_detail: string; reported_latitude?: number | null; reported_longitude?: number | null; reporter_institute_name?: string | null; created_at: string; live_until?: string | null; last_reposted_at?: string | null; repost_count?: number; verified_at?: string | null; verified_by?: string | null; media_paths: string[]; evidence_url?: string; reporter_avatar_url?: string; reporter_id: string; profiles?: DbAuthor | DbAuthor[] | null; issue_confirmations?: { user_id: string }[]; issue_comments?: { count: number }[] };
export type DbIssueReflection = { id: string; issue_id: string; author_id: string; body: string; is_official: boolean; comment_kind: "reflection" | "repost" | "work_done" | "verification" | "assignment"; media_paths: string[]; media_urls?: string[]; created_at: string; author_avatar_url?: string; issue_title?: string; profiles?: DbAuthor | DbAuthor[] | null };
export type DbStaffIssueAssignment = { id: string; issue_id: string; institute_id: string; staff_id: string; assigned_by: string; status: "assigned" | "in_progress" | "fixed"; public_contact_phone: string; assignment_note: string; created_at: string; updated_at: string; profiles?: DbAuthor | DbAuthor[] | null };
export type DbAiMessage = { id: string; conversation_id: string; sender: "user" | "assistant"; body: string; created_at: string };
export type DbInstituteWorkspace = { id: string; name: string; address: string | null };

export const DEMO_INSTITUTE_ID = "11111111-1111-1111-1111-111111111111";

function fail(error: { message: string } | null) { if (error) throw new Error(error.message); }

export const NATIVE_AUTH_CALLBACK = "com.inspectra.app://auth/callback";

export function authRedirectUrl() {
  if (Capacitor.isNativePlatform()) return NATIVE_AUTH_CALLBACK;
  const configured = String(import.meta.env.VITE_PUBLIC_APP_URL || "").replace(/\/$/, "");
  return configured || window.location.origin;
}

export function isAuthReturnUrl(href = window.location.href) {
  return /(?:[?&#])(?:code|access_token|refresh_token|error)=/.test(href);
}

export async function consumeAuthUrl(rawUrl: string) {
  let parsed: URL;
  try { parsed = new URL(rawUrl); }
  catch { parsed = new URL(rawUrl.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, "https://")); }
  const fromHash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
  const code = parsed.searchParams.get("code") || fromHash.get("code");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    fail(error);
    return true;
  }
  const access_token = fromHash.get("access_token") || parsed.searchParams.get("access_token");
  const refresh_token = fromHash.get("refresh_token") || parsed.searchParams.get("refresh_token");
  if (access_token && refresh_token) {
    const { error } = await supabase.auth.setSession({ access_token, refresh_token });
    fail(error);
    return true;
  }
  return false;
}

export async function currentSession(): Promise<Session | null> { const { data, error } = await supabase.auth.getSession(); fail(error); return data.session; }
export async function signInWithGoogle() {
  try { window.sessionStorage.setItem("inspectra-intro-done", "1"); } catch { /* private mode */ }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: authRedirectUrl(), skipBrowserRedirect: Capacitor.isNativePlatform() },
  });
  fail(error);
  if (Capacitor.isNativePlatform() && data.url) await openAuthBrowser(data.url);
}
export async function signOut() { const { error } = await supabase.auth.signOut(); fail(error); }

export async function getProfile(): Promise<DbProfile | null> {
  const extended = await supabase.from("profiles").select("id, username, display_name, avatar_path, bio, pronouns, link_url, banner_text, gender, institute_name, student_uin, department_name, identity_verified_at, staff_verified_at, campus_name, campus_address, campus_place_id, campus_latitude, campus_longitude, location_visibility, role, verification").maybeSingle();
  if (!extended.error) return extended.data as DbProfile | null;
  // Keeps the sign-in flow working while the latest optional campus migration is being applied.
  if (/institute_name|student_uin|department_name|identity_verified_at|staff_verified_at|campus_name|campus_address|campus_place_id|campus_latitude|campus_longitude|location_visibility/i.test(extended.error.message)) {
    const basic = await supabase.from("profiles").select("id, username, display_name, avatar_path, bio, pronouns, link_url, banner_text, gender, role, verification").maybeSingle();
    fail(basic.error); return basic.data as DbProfile | null;
  }
  fail(extended.error); return null;
}

export async function completeIdentityVerification(input: { instituteName: string; departmentName: string; studentUin?: string; staffAccessCode?: string }) {
  const { data, error } = await supabase.rpc("complete_identity_verification", { new_institute_name: input.instituteName, new_department_name: input.departmentName, new_student_uin: input.studentUin || null, new_staff_access_code: input.staffAccessCode || null });
  fail(error);
  return data as DbProfile;
}

export async function getProfileByUsername(username: string): Promise<DbProfile | null> {
  // This RPC returns a safe shareable projection; precise coordinates never leave the database.
  const { data, error } = await supabase.rpc("get_public_profile", { target_username: username.toLowerCase() }).maybeSingle();
  fail(error); return data as DbProfile | null;
}
export async function saveProfile(input: { username: string; displayName: string; avatarPath: string | null; bio: string; pronouns?: string; linkUrl?: string; bannerText?: string; gender?: string; language?: string }) {
  const { data, error } = await supabase.rpc("update_my_profile", { new_username: input.username, new_display_name: input.displayName, new_avatar_path: input.avatarPath, new_bio: input.bio, new_pronouns: input.pronouns || null, new_link_url: input.linkUrl || null, new_banner_text: input.bannerText || null, new_gender: input.gender || null, new_language: input.language ?? "en" });
  fail(error); return data as DbProfile;
}

export async function saveCampus(input: { instituteName: string; latitude: number | null; longitude: number | null; campusName?: string; campusAddress?: string; campusPlaceId?: string; visibility?: LocationVisibility }) {
  const { data, error } = await supabase.rpc("set_my_campus", {
    new_institute_name: input.instituteName,
    new_campus_latitude: input.latitude,
    new_campus_longitude: input.longitude,
    new_campus_name: input.campusName || null,
    new_campus_address: input.campusAddress || null,
    new_campus_place_id: input.campusPlaceId || null,
    new_location_visibility: input.visibility ?? "public"
  });
  fail(error); return data as DbProfile;
}

export async function getMyInstitute() {
  const { data, error } = await supabase.rpc("get_my_institute").maybeSingle();
  fail(error);
  return data as DbInstituteWorkspace | null;
}

export async function requestInstituteAccess() { const { error } = await supabase.rpc("request_institute_access", { target_institute: DEMO_INSTITUTE_ID }); fail(error); }
export async function enterDemoWorkspace() { const { error } = await supabase.rpc("enter_demo_workspace"); fail(error); }

export async function listIssues(instituteId?: string): Promise<DbIssue[]> {
  const workspaceId = instituteId ?? (await getMyInstitute())?.id;
  if (!workspaceId) return [];
  const columns = "id, public_ref, title, description, category, priority, status, location_detail, reported_latitude, reported_longitude, reporter_institute_name, created_at, live_until, last_reposted_at, repost_count, verified_at, verified_by, media_paths, reporter_id, profiles!issues_reporter_id_fkey(username, display_name, institute_name, avatar_path, role, staff_verified_at), issue_confirmations(user_id), issue_comments(count)";
  const extended = await supabase.from("issues").select(columns).eq("institute_id", workspaceId).order("created_at", { ascending: false });
  const legacy = extended.error && /reported_latitude|reported_longitude|reporter_institute_name|live_until|last_reposted_at|repost_count|verified_at|verified_by/i.test(extended.error.message)
    ? await supabase.from("issues").select("id, public_ref, title, description, category, priority, status, location_detail, created_at, media_paths, reporter_id, profiles!issues_reporter_id_fkey(username, display_name, institute_name, avatar_path), issue_confirmations(user_id), issue_comments(count)").eq("institute_id", workspaceId).order("created_at", { ascending: false })
    : extended;
  fail(legacy.error);
  const issues = (legacy.data ?? []) as DbIssue[];
  return Promise.all(issues.map(async (issue) => {
    const profile = Array.isArray(issue.profiles) ? issue.profiles[0] : issue.profiles;
    const [evidence, reporterAvatar] = await Promise.all([
      issue.media_paths?.[0] ? signedEvidenceUrl(issue.media_paths[0]).catch(() => "") : Promise.resolve(""),
      profile?.avatar_path ? signedEvidenceUrl(profile.avatar_path).catch(() => "") : Promise.resolve("")
    ]);
    const legacyLiveUntil = new Date(new Date(issue.created_at).getTime() + 24 * 60 * 60 * 1000).toISOString();
    return { ...issue, live_until: issue.live_until ?? legacyLiveUntil, repost_count: issue.repost_count ?? 0, evidence_url: evidence || undefined, reporter_avatar_url: reporterAvatar || undefined };
  }));
}

export async function createIssue(input: { instituteId?: string; title: string; description: string; category: string; priority: DbIssue["priority"]; location: string; latitude?: number | null; longitude?: number | null; instituteName?: string; mediaPaths?: string[] }) {
  const { data: userData, error: userError } = await supabase.auth.getUser(); fail(userError);
  if (!userData.user) throw new Error("Please sign in first.");
  const workspaceId = input.instituteId ?? (await getMyInstitute())?.id;
  if (!workspaceId) throw new Error("Complete your institute setup before reporting an issue.");
  const { data, error } = await supabase.from("issues").insert({ institute_id: workspaceId, reporter_id: userData.user.id, title: input.title, description: input.description, category: input.category, priority: input.priority, location_detail: input.location, reported_latitude: input.latitude ?? null, reported_longitude: input.longitude ?? null, reporter_institute_name: input.instituteName ?? null, media_paths: input.mediaPaths ?? [] }).select().single();
  fail(error); return data as DbIssue;
}

export async function listAiMessages(): Promise<DbAiMessage[]> {
  const { data, error } = await supabase.from("ai_messages").select("id, conversation_id, sender, body, created_at").order("created_at", { ascending: true });
  fail(error); return (data ?? []) as DbAiMessage[];
}

export async function sendAiMessage(body: string): Promise<DbAiMessage> {
  const { data, error } = await supabase.functions.invoke("clarus-ai", { body: { message: body.trim() } });
  fail(error);
  if (!data?.message) throw new Error("AI did not return a reply.");
  return data.message as DbAiMessage;
}

export async function toggleIssueConfirmation(issueId: string, currentlyConfirmed: boolean) {
  if (currentlyConfirmed) { const { error } = await supabase.from("issue_confirmations").delete().eq("issue_id", issueId); fail(error); return; }
  const { data: userData, error: userError } = await supabase.auth.getUser(); fail(userError);
  if (!userData.user) throw new Error("Please sign in first.");
  const { error } = await supabase.from("issue_confirmations").insert({ issue_id: issueId, user_id: userData.user.id }); fail(error);
}

export async function listIssueReflections(issueId: string): Promise<DbIssueReflection[]> {
  const { data, error } = await supabase.from("issue_comments").select("id, issue_id, author_id, body, is_official, comment_kind, media_paths, created_at, profiles!issue_comments_author_id_fkey(username, display_name, avatar_path, role, staff_verified_at)").eq("issue_id", issueId).order("created_at", { ascending: true });
  fail(error);
  return Promise.all(((data ?? []) as DbIssueReflection[]).map(async (reflection) => {
    const profile = Array.isArray(reflection.profiles) ? reflection.profiles[0] : reflection.profiles;
    const [mediaUrls, authorAvatar] = await Promise.all([
      Promise.all((reflection.media_paths ?? []).map((path) => signedEvidenceUrl(path).catch(() => ""))),
      profile?.avatar_path ? signedEvidenceUrl(profile.avatar_path).catch(() => "") : Promise.resolve("")
    ]);
    return { ...reflection, media_urls: mediaUrls.filter(Boolean), author_avatar_url: authorAvatar || undefined };
  }));
}

/** Reflections written by one member, used by the public profile gallery. */
export async function listProfileReflections(userId: string): Promise<DbIssueReflection[]> {
  const { data, error } = await supabase
    .from("issue_comments")
    .select("id, issue_id, author_id, body, is_official, comment_kind, media_paths, created_at, profiles!issue_comments_author_id_fkey(username, display_name, avatar_path, role, staff_verified_at)")
    .eq("author_id", userId)
    .eq("comment_kind", "reflection")
    .order("created_at", { ascending: false });
  fail(error);

  return Promise.all(((data ?? []) as DbIssueReflection[]).map(async (reflection) => {
    const profile = Array.isArray(reflection.profiles) ? reflection.profiles[0] : reflection.profiles;
    const [mediaUrls, authorAvatar] = await Promise.all([
      Promise.all((reflection.media_paths ?? []).map((path) => signedEvidenceUrl(path).catch(() => ""))),
      profile?.avatar_path ? signedEvidenceUrl(profile.avatar_path).catch(() => "") : Promise.resolve("")
    ]);
    return { ...reflection, media_urls: mediaUrls.filter(Boolean), author_avatar_url: authorAvatar || undefined };
  }));
}

export async function addIssueReflection(issueId: string, body: string, mediaPaths: string[] = []) {
  const { data, error } = await supabase.rpc("add_issue_reflection", { target_issue: issueId, reflection_body: body, reflection_media_paths: mediaPaths });
  fail(error); return data as DbIssueReflection;
}

export async function repostIssue(issueId: string) {
  const { data, error } = await supabase.rpc("repost_issue", { target_issue: issueId });
  fail(error); return data as DbIssue;
}

export async function submitIssueWorkDone(issueId: string, note: string, proofPaths: string[] = []) {
  const { data, error } = await supabase.rpc("submit_issue_work_done", { target_issue: issueId, work_note: note, proof_paths: proofPaths });
  fail(error); return data as DbIssue;
}

export async function verifyIssue(issueId: string, note?: string) {
  const { data, error } = await supabase.rpc("verify_issue", { target_issue: issueId, verification_note: note || null });
  fail(error); return data as DbIssue;
}

export async function listStaffIssueAssignments(instituteId: string): Promise<DbStaffIssueAssignment[]> {
  const { data, error } = await supabase
    .from("staff_issue_assignments")
    .select("id, issue_id, institute_id, staff_id, assigned_by, status, public_contact_phone, assignment_note, created_at, updated_at, profiles!staff_issue_assignments_staff_id_fkey(username, display_name, avatar_path, role, staff_verified_at)")
    .eq("institute_id", instituteId)
    .order("updated_at", { ascending: false });
  // The app remains usable until the SQL migration has been applied.
  if (error?.code === "42P01" || error?.code === "42703") return [];
  fail(error);
  return (data ?? []) as DbStaffIssueAssignment[];
}

export async function assignMyIssue(input: { issueId: string; contactPhone: string; status: "assigned" | "in_progress" | "fixed"; note?: string }) {
  const { data, error } = await supabase.rpc("assign_my_issue", {
    target_issue: input.issueId,
    new_contact_phone: input.contactPhone,
    new_status: input.status,
    new_note: input.note?.trim() || null
  });
  fail(error);
  return data as DbStaffIssueAssignment;
}

export function subscribeToIssueReflections(issueId: string, onChange: () => void) {
  return supabase.channel(`issue-reflections:${issueId}`).on("postgres_changes", { event: "*", schema: "public", table: "issue_comments", filter: `issue_id=eq.${issueId}` }, onChange).subscribe();
}

export type DbCommunity = { id: string; name: string; topic: string; invite_code: string; created_at: string; is_official: boolean; created_by: string; avatar_path?: string | null };
export type DbCommunityMessage = { id: string; body: string | null; attachment_path: string | null; attachment_type: "image" | "file" | "audio" | null; is_official: boolean; created_at: string; author_id: string; profiles: { username: string | null; display_name: string | null; avatar_path: string | null }[] };
export type DbCommunityMember = { user_id: string; role: "owner" | "member"; status: "pending" | "approved" | "rejected"; approved_at: string | null; created_at: string; profiles: { username: string | null; display_name: string | null; avatar_path: string | null } | { username: string | null; display_name: string | null; avatar_path: string | null }[] | null };

export async function listMyCommunities(): Promise<DbCommunity[]> {
  const { data: userData, error: userError } = await supabase.auth.getUser(); fail(userError);
  if (!userData.user) return [];
  const workspace = await getMyInstitute();
  if (!workspace) return [];
  const extended = await supabase.from("community_memberships").select("communities!inner(id, name, topic, invite_code, created_at, is_official, created_by, avatar_path)").eq("user_id", userData.user.id).eq("status", "approved").eq("communities.institute_id", workspace.id);
  if (!extended.error) return (extended.data ?? []).map((row) => row.communities as unknown as DbCommunity);
  if (extended.error.code !== "42703") { fail(extended.error); return []; }
  // Keeps the app usable until the avatar migration has been run once.
  const legacy = await supabase.from("community_memberships").select("communities!inner(id, name, topic, invite_code, created_at, is_official, created_by)").eq("user_id", userData.user.id).eq("status", "approved").eq("communities.institute_id", workspace.id);
  fail(legacy.error);
  return (legacy.data ?? []).map((row) => row.communities as unknown as DbCommunity);
}

export async function createPrivateCommunity(instituteId: string, name: string, topic: string) { const { data, error } = await supabase.rpc("create_community", { target_institute: instituteId, community_name: name, community_topic: topic }); fail(error); return data as DbCommunity; }

export async function updateCommunityAvatar(communityId: string, avatarPath: string) {
  const { data, error } = await supabase.rpc("update_community_avatar", { target_community: communityId, new_avatar_path: avatarPath });
  fail(error);
  return data as DbCommunity;
}

export async function listCommunityMessages(communityId: string): Promise<DbCommunityMessage[]> {
  const { data, error } = await supabase.from("community_messages").select("id, body, attachment_path, attachment_type, is_official, created_at, author_id, profiles!community_messages_author_id_fkey(username, display_name, avatar_path)").eq("community_id", communityId).order("created_at", { ascending: true });
  fail(error); return (data ?? []) as DbCommunityMessage[];
}

export async function listCommunityMembers(communityId: string): Promise<DbCommunityMember[]> {
  const { data, error } = await supabase.from("community_memberships").select("user_id, role, status, approved_at, created_at, profiles!community_memberships_user_id_fkey(username, display_name, avatar_path)").eq("community_id", communityId).eq("status", "approved").order("created_at", { ascending: true });
  fail(error); return (data ?? []) as DbCommunityMember[];
}

export async function sendCommunityMessage(communityId: string, body: string, attachment?: { path: string; type: "image" | "file" | "audio" }) {
  const { data: userData, error: userError } = await supabase.auth.getUser(); fail(userError);
  if (!userData.user) throw new Error("Please sign in first.");
  const { error } = await supabase.from("community_messages").insert({ community_id: communityId, author_id: userData.user.id, body, attachment_path: attachment?.path, attachment_type: attachment?.type }); fail(error);
}

export function subscribeToCommunityMessages(communityId: string, onChange: () => void) {
  return supabase.channel(`community:${communityId}`).on("postgres_changes", { event: "*", schema: "public", table: "community_messages", filter: `community_id=eq.${communityId}` }, onChange).on("postgres_changes", { event: "UPDATE", schema: "public", table: "communities", filter: `id=eq.${communityId}` }, onChange).subscribe();
}

export async function requestCommunityJoin(inviteCode: string) { const { data, error } = await supabase.rpc("request_community_join", { code: inviteCode }); fail(error); return data as "pending" | "approved" | "rejected"; }

export async function uploadEvidence(file: File, scope: "issues" | "avatars" | "community" | "reflections") {
  const { data: userData, error: userError } = await supabase.auth.getUser(); fail(userError);
  if (!userData.user) throw new Error("Please sign in first.");
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${userData.user.id}/${scope}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from("evidence").upload(path, file, { upsert: false, contentType: file.type }); fail(error);
  return path;
}

export async function uploadCommunityAvatar(communityId: string, file: File) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  fail(userError);
  if (!userData.user) throw new Error("Please sign in first.");

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${userData.user.id}/community/${communityId}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from("evidence").upload(path, file, {
    upsert: false,
    contentType: file.type,
  });
  fail(error);
  return path;
}

export async function signedEvidenceUrl(path: string) {
  const { data, error } = await supabase.storage.from("evidence").createSignedUrl(path, 60 * 30);

  // A message can outlive the uploaded object (for example, an old demo file
  // or a file removed from Storage). That must never break the chat screen.
  if (error && /object not found/i.test(error.message)) return "";
  fail(error);
  if (!data?.signedUrl) throw new Error("Unable to create evidence link.");
  return data.signedUrl;
}

export function subscribeToInstitute(instituteId: string, onChange: () => void) {
  return supabase.channel(`institute:${instituteId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "issues", filter: `institute_id=eq.${instituteId}` }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "issue_status_updates" }, onChange)
    // Re-query through RLS on every reflection event so profile galleries update
    // without exposing records from another institute.
    .on("postgres_changes", { event: "*", schema: "public", table: "issue_comments" }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "staff_issue_assignments", filter: `institute_id=eq.${instituteId}` }, onChange)
    .subscribe();
}
