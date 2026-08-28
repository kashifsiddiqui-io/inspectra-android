import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "./prahari.css";
import { addIssueReflection, completeIdentityVerification, consumeAuthUrl, createIssue, createPrivateCommunity, currentSession, enterDemoWorkspace, getMyInstitute, getProfile, getProfileByUsername, isAuthReturnUrl, listAiMessages, listCommunityMembers, listCommunityMessages, listIssueReflections, listIssues, listProfileReflections, listMyCommunities, listStaffIssueAssignments, repostIssue, requestCommunityJoin, saveCampus, saveProfile, sendAiMessage, sendCommunityMessage, signInWithGoogle, signOut, signedEvidenceUrl, submitIssueWorkDone, subscribeToCommunityMessages, subscribeToInstitute, subscribeToIssueReflections, toggleIssueConfirmation, updateCommunityAvatar, uploadCommunityAvatar, uploadEvidence, verifyIssue, type DbAiMessage, type DbIssue, type DbIssueReflection, type DbProfile, type DbStaffIssueAssignment } from "./lib/prahari-api";
import ControlRoom from "./control-room";
import { closeAuthBrowser, listenNativeAuthReturn } from "./capacitor-native";
import { DEMO_AVATAR, demoAssignmentEvent, demoAssignmentFor, demoLiveIssues, demoReflectionStorageKey, isDemoLiveIssue, resetStoredDemoState } from "./demo-live";
import { isSupabaseConfigured, supabase } from "./lib/supabase";

function publicAppOrigin() {
  const configured = String(import.meta.env.VITE_PUBLIC_APP_URL || "").replace(/\/$/, "");
  if (configured) return configured;
  return window.location.origin;
}
function shareableUrl(search: string) {
  const query = search.startsWith("?") ? search : `?${search}`;
  return `${publicAppOrigin()}/${query}`;
}
async function shareToWhatsApp(text: string) {
  const href = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
  const popup = window.open(href, "_blank", "noopener,noreferrer");
  if (popup) return;
  try {
    await navigator.clipboard.writeText(text);
    alert("WhatsApp did not open here. The shareable link was copied — paste it in WhatsApp.");
  } catch {
    window.location.assign(href);
  }
}

type Tab = "issues" | "report" | "ai" | "profile";
type Priority = "Low" | "Medium" | "High" | "Urgent";
type Status = "Reported" | "Acknowledged" | "Assigned" | "In Progress" | "Fixed" | "Resolved";

type Issue = {
  id: string;
  title: string;
  description: string;
  category: string;
  priority: Priority;
  status: Status;
  location: string;
  createdAt: string;
  confirms: number;
  comments: number;
  tone: "cream" | "sage" | "forest";
  mine?: boolean;
  confirmed?: boolean;
  photo?: string;
  authorId?: string;
  instituteName?: string;
  reporterUsername?: string;
  reporterDisplayName?: string;
  reporterImage?: string;
  liveUntil?: string | null;
  lastRepostedAt?: string | null;
  repostCount?: number;
  verifiedAt?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  reporterIsStaff?: boolean;
};

type UpdateMessage = {
  id: number;
  author: string;
  text: string;
  time: string;
  own?: boolean;
  official?: boolean;
  image?: string;
  fileName?: string;
  fileKind?: "pdf" | "word" | "sheet" | "text" | "file";
  fileUrl?: string;
  attachmentMissing?: boolean;
  authorImage?: string;
  eventType?: "community-photo-updated";
};

type PrivateCommunity = {
  id: string;
  name: string;
  topic: string;
  memberCount: number;
  createdAt: string;
  inviteLink: string;
  lastMessage: string;
  lastUpdated: string;
  official?: boolean;
  createdByMe?: boolean;
  avatarPath?: string | null;
  avatarImage?: string;
};

type CommunityMember = { id: string; username: string; displayName: string; image?: string; joinedAt: string; role: "owner" | "member" };

const institute = "Aasra Elder Care Home";
const campusTileUrl = import.meta.env.VITE_GEOAPIFY_API_KEY
  ? `https://maps.geoapify.com/v1/tile/carto/{z}/{x}/{y}.png?apiKey=${import.meta.env.VITE_GEOAPIFY_API_KEY}`
  : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const campusTileAttribution = import.meta.env.VITE_GEOAPIFY_API_KEY
  ? '&copy; <a href="https://www.geoapify.com/">Geoapify</a> &copy; OpenStreetMap contributors'
  : "&copy; OpenStreetMap contributors";
const categories = [
  "Infrastructure / Maintenance", "Hygiene & Sanitation", "Food & Ration Quality",
  "Medical / Healthcare Access", "Staff Conduct / Neglect", "Safety & Security",
  "Scheme / Financial Irregularity", "Beneficiary Welfare Concern", "Other"
];
const seedIssues: Issue[] = [
  { id: "demo-101", title: "Water leakage near the dining hall", description: "Water is collecting near the dining hall entrance after rain. The floor becomes slippery for residents.", category: "Infrastructure / Maintenance", priority: "Urgent", status: "Assigned", location: "Dining hall entrance, Ground Floor", createdAt: "18 min ago", confirms: 12, comments: 4, tone: "cream" },
  { id: "demo-102", title: "Wheelchair ramp surface needs repair", description: "The ramp outside the activity room becomes unsafe when wet. A non-slip surface is needed.", category: "Beneficiary Welfare Concern", priority: "High", status: "In Progress", location: "Activity room, East Wing", createdAt: "Today, 10:30 AM", confirms: 8, comments: 6, tone: "sage", mine: true },
  { id: "demo-103", title: "Washroom deep-cleaning completed", description: "The washroom beside Ward B has been cleaned and verified during the morning round.", category: "Hygiene & Sanitation", priority: "Medium", status: "Resolved", location: "Ward B washroom", createdAt: "Yesterday", confirms: 15, comments: 3, tone: "forest", mine: true }
];

const demoMemberProfiles: Record<string, DbProfile> = {
  meera_updates: {
    id: "demo-meera-updates", username: "meera_updates", display_name: "Meera S.", avatar_path: null,
    bio: "Verified community member · sharing campus safety updates.", pronouns: null, link_url: null,
    banner_text: null, gender: null, institute_name: institute, student_uin: null, department_name: null,
    identity_verified_at: null, staff_verified_at: null, campus_name: "Main campus", campus_address: null,
    campus_place_id: null, campus_latitude: null, campus_longitude: null, location_visibility: "public",
    role: "beneficiary", verification: "verified"
  },
  campus_facilities: {
    id: "demo-campus-facilities", username: "campus_facilities", display_name: "Campus Facilities", avatar_path: null,
    bio: "Official facilities coordination account.", pronouns: null, link_url: null,
    banner_text: "Official staff", gender: null, institute_name: institute, student_uin: null, department_name: null,
    identity_verified_at: null, staff_verified_at: new Date(0).toISOString(), campus_name: "Main campus", campus_address: null,
    campus_place_id: null, campus_latitude: null, campus_longitude: null, location_visibility: "public",
    role: "staff", verification: "verified"
  }
};

const relativeTime = (date: string) => {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
  return `${Math.floor(seconds / 86400)} days ago`;
};
resetStoredDemoState();
function readDemoReflections(): DbIssueReflection[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(demoReflectionStorageKey) || "[]");
    // Blob preview URLs are temporary and cannot survive a reload. Production
    // reflections persist their media as Supabase Storage paths instead. The
    // demo uses a compressed data image, which is stable across refreshes.
    return Array.isArray(parsed)
      ? (parsed as DbIssueReflection[]).map((reflection) => ({
        ...reflection,
        media_urls: (reflection.media_urls ?? []).filter((url) => url.startsWith("data:image/"))
      }))
      : [];
  } catch { return []; }
}

function compressDemoImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const source = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const maxEdge = 1000;
      const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(source);
      resolve(canvas.toDataURL("image/jpeg", 0.78));
    };
    image.onerror = () => { URL.revokeObjectURL(source); reject(new Error("That image could not be prepared.")); };
    image.src = source;
  });
}
const documentKind = (name: string): NonNullable<UpdateMessage["fileKind"]> => {
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "pdf") return "pdf";
  if (extension === "doc" || extension === "docx") return "word";
  if (extension === "xls" || extension === "xlsx") return "sheet";
  if (extension === "txt") return "text";
  return "file";
};
const documentLabel = (kind: NonNullable<UpdateMessage["fileKind"]>) => kind === "pdf" ? "PDF" : kind === "word" ? "WORD" : kind === "sheet" ? "SHEET" : kind === "text" ? "TEXT" : "FILE";
const fileNameFromPath = (path: string | null) => {
  if (!path) return "Shared document";
  const lastPart = path.split("/").pop() || "Shared document";
  return lastPart.replace(/^\d+-/, "");
};
const titleCase = (value: string) => value.split("_").map((piece) => piece.charAt(0).toUpperCase() + piece.slice(1)).join(" ");
const toUiIssue = (issue: DbIssue, userId?: string): Issue => {
  const reporter = Array.isArray(issue.profiles) ? issue.profiles[0] : issue.profiles;
  return {
    id: issue.id, title: issue.title, description: issue.description, category: issue.category,
    priority: titleCase(issue.priority) as Priority, status: titleCase(issue.status) as Status,
    location: issue.location_detail, createdAt: relativeTime(issue.created_at),
    confirms: issue.issue_confirmations?.length ?? 0, comments: issue.issue_comments?.[0]?.count ?? 0,
    tone: issue.priority === "urgent" ? "cream" : issue.priority === "high" ? "sage" : "forest",
    mine: issue.reporter_id === userId, confirmed: Boolean(issue.issue_confirmations?.some((confirmation) => confirmation.user_id === userId)), photo: issue.evidence_url, authorId: issue.reporter_id,
    instituteName: issue.reporter_institute_name || reporter?.institute_name || institute, reporterUsername: reporter?.username || "verified_member", reporterDisplayName: reporter?.display_name || undefined, reporterImage: issue.reporter_avatar_url, reporterIsStaff: reporter?.role === "staff" && Boolean(reporter.staff_verified_at), liveUntil: issue.live_until ?? null, lastRepostedAt: issue.last_reposted_at ?? null, repostCount: issue.repost_count ?? 0, verifiedAt: issue.verified_at ?? null, latitude: issue.reported_latitude ?? null, longitude: issue.reported_longitude ?? null,
  };
};

function Icon({ name }: { name: "issues" | "report" | "reports" | "profile" | "assistant" | "pin" | "camera" | "check" | "comment" | "arrow" | "shield" | "close" | "attach" | "mic" | "smile" | "more" | "community" | "share" | "info" | "grid" | "settings" | "logout" | "theme" | "phone" }) {
  const props = { viewBox: "0 0 24 24", "aria-hidden": true };
  if (name === "issues") return <svg {...props}><path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h10a2.5 2.5 0 0 1 2.5 2.5v8A2.5 2.5 0 0 1 17 16H11l-4.8 4v-4H7A2.5 2.5 0 0 1 4.5 13.5v-8Z"/><path d="M8 8.5h8M8 11.5h5"/></svg>;
  if (name === "report") return <svg {...props}><path d="M12 4v16M4 12h16"/><circle cx="12" cy="12" r="8.5"/></svg>;
  if (name === "reports") return <svg {...props}><path d="M7 3.5h8.5L19 7v13.5H7A2 2 0 0 1 5 18.5v-13A2 2 0 0 1 7 3.5Z"/><path d="M15 3.5V7h4M8.5 11h7M8.5 14.5h7M8.5 18h4"/></svg>;
  if (name === "profile") return <svg {...props}><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.9-3.4 3.4-5.2 7.5-5.2s6.6 1.8 7.5 5.2"/></svg>;
  if (name === "assistant") return <svg {...props}><path d="M12 3.5 13.8 8l4.7 1.8-4.7 1.8L12 16l-1.8-4.4-4.7-1.8L10.2 8 12 3.5Z"/><path d="m18 15 .8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8L18 15Z"/></svg>;
  if (name === "pin") return <svg {...props}><path d="M12 21s6.3-5.2 6.3-11.2a6.3 6.3 0 1 0-12.6 0C5.7 15.8 12 21 12 21Z"/><circle cx="12" cy="9.8" r="2.1"/></svg>;
  if (name === "camera") return <svg {...props}><path d="M4 8h3l1.4-2h7.2L17 8h3a1 1 0 0 1 1 1v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13.5" r="3.3"/></svg>;
  if (name === "check") return <svg {...props}><path d="m5 12.5 4.2 4L19 7"/></svg>;
  if (name === "comment") return <svg {...props}><path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h10a2.5 2.5 0 0 1 2.5 2.5v8A2.5 2.5 0 0 1 17 16H11l-4.8 4v-4H7A2.5 2.5 0 0 1 4.5 13.5v-8Z"/></svg>;
  if (name === "arrow") return <svg {...props}><path d="M5 12h14m-6-6 6 6-6 6"/></svg>;
  if (name === "shield") return <svg {...props}><path d="M12 3.5 19 6v5.2c0 4.3-2.7 7.6-7 9.3-4.3-1.7-7-5-7-9.3V6l7-2.5Z"/><path d="m8.7 12 2.1 2.1 4.6-4.7"/></svg>;
  if (name === "community") return <svg {...props}><circle cx="12" cy="7.2" r="2.8"/><circle cx="6.3" cy="9.5" r="2.1"/><circle cx="17.7" cy="9.5" r="2.1"/><path d="M7.2 19c.8-3.2 2.4-4.8 4.8-4.8s4 1.6 4.8 4.8M2.8 18.2c.5-2.2 1.6-3.4 3.5-3.7M21.2 18.2c-.5-2.2-1.6-3.4-3.5-3.7"/></svg>;
  if (name === "share") return <svg {...props}><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/></svg>;
  if (name === "info") return <svg {...props}><circle cx="12" cy="12" r="8.5"/><path d="M12 10.5v5M12 7.7h.01"/></svg>;
  if (name === "settings") return <svg {...props}><circle cx="12" cy="12" r="3"/><path d="M19.2 13.4a7.7 7.7 0 0 0 .1-1.4 7.7 7.7 0 0 0-.1-1.4l2-1.5-2-3.5-2.4 1a7.6 7.6 0 0 0-2.4-1.4L14 2.5h-4l-.4 2.7a7.6 7.6 0 0 0-2.4 1.4l-2.4-1-2 3.5 2 1.5a7.7 7.7 0 0 0-.1 1.4c0 .5 0 .9.1 1.4l-2 1.5 2 3.5 2.4-1a7.6 7.6 0 0 0 2.4 1.4l.4 2.7h4l.4-2.7a7.6 7.6 0 0 0 2.4-1.4l2.4 1 2-3.5-2-1.5Z"/></svg>;
  if (name === "logout") return <svg {...props}><path d="M10 4H6.8A1.8 1.8 0 0 0 5 5.8v12.4A1.8 1.8 0 0 0 6.8 20H10M13 8l4 4-4 4M8.5 12H17"/></svg>;
  if (name === "theme") return <svg {...props}><path d="M20 14.1A7.8 7.8 0 0 1 9.9 4a8 8 0 1 0 10.1 10.1Z"/></svg>;
  if (name === "phone") return <svg {...props}><path d="M7.2 3.8 10 7.1 8.2 9.2c.9 2 2.5 3.6 4.5 4.5l2.1-1.8 3.3 2.8-1.2 3.6c-.2.7-.9 1.1-1.6 1-6.6-.9-11.6-5.9-12.5-12.5-.1-.7.3-1.4 1-1.6l3.4-1.4Z"/></svg>;
  if (name === "grid") return <svg {...props}><rect x="5" y="4" width="4" height="4" rx=".5"/><rect x="15" y="4" width="4" height="4" rx=".5"/><rect x="5" y="10" width="4" height="4" rx=".5"/><rect x="15" y="10" width="4" height="4" rx=".5"/><rect x="5" y="16" width="4" height="4" rx=".5"/><rect x="15" y="16" width="4" height="4" rx=".5"/></svg>;
  if (name === "attach") return <svg {...props}><path d="m8.4 12.7 6.7-6.7a3.2 3.2 0 1 1 4.5 4.5l-8.2 8.2a5.1 5.1 0 1 1-7.2-7.2l7.6-7.6"/></svg>;
  if (name === "mic") return <svg {...props}><rect x="8.5" y="3" width="7" height="11" rx="3.5"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7"/></svg>;
  if (name === "smile") return <svg {...props}><circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5c1 1.1 2.2 1.7 3.5 1.7s2.5-.6 3.5-1.7M9 9.5h.01M15 9.5h.01"/></svg>;
  if (name === "more") return <svg {...props}><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/></svg>;
  return <svg {...props}><path d="m7 7 10 10M17 7 7 17"/></svg>;
}

function Avatar({ username, image }: { username: string; image?: string }) {
  return <span className="p-avatar">{image ? <img src={image} alt=""/> : username.slice(0, 1).toUpperCase()}</span>;
}

function CommunityAvatar({ community, className = "" }: { community: PrivateCommunity; className?: string }) {
  return <span className={`p-group-avatar ${className}`}>{community.avatarImage ? <img src={community.avatarImage} alt=""/> : <Icon name="community"/>}</span>;
}
function SharedFileCard({ message, open }: { message: UpdateMessage; open: () => void }) {
  const kind = message.fileKind || documentKind(message.fileName || "");
  if (message.attachmentMissing) return <div className={`p-shared-file p-file-${kind} is-unavailable`} aria-label={`${message.fileName || "Shared document"} is unavailable`}><span className="p-file-badge">{documentLabel(kind)}</span><span className="p-file-copy"><b>{message.fileName || "Shared document"}</b><small>File is no longer available</small></span><Icon name="close"/></div>;
  return <button className={`p-shared-file p-file-${kind}`} type="button" onClick={open} aria-label={`Open ${message.fileName || "shared document"}`}><span className="p-file-badge">{documentLabel(kind)}</span><span className="p-file-copy"><b>{message.fileName || "Shared document"}</b><small>Tap to open securely</small></span><Icon name="arrow"/></button>;
}

function StatusChip({ status }: { status: Status }) { return <span className={"p-status status-" + status.toLowerCase().replace(/\s/g, "-")}>{status === "Fixed" ? "Fixed · verify" : status}</span>; }
function PriorityChip({ priority }: { priority: Priority }) { return <span className={"p-priority priority-" + priority.toLowerCase()}>{priority === "Urgent" ? "Safety-critical" : priority}</span>; }
function Visual({ issue }: { issue: Issue }) {
  const [broken, setBroken] = useState(false);
  if (issue.photo && !broken) return <img className="p-evidence-photo" src={issue.photo} alt="Issue evidence" onError={() => setBroken(true)}/>;
  if (issue.photo && broken) return <div className="p-evidence-photo p-evidence-broken" role="img" aria-label="Image unavailable">Image unavailable</div>;
  return <div className={"p-evidence-placeholder tone-" + issue.tone}><Icon name="camera"/><span>Evidence attached</span></div>;
}

function assignmentStaff(assignment: DbStaffIssueAssignment) { return Array.isArray(assignment.profiles) ? assignment.profiles[0] : assignment.profiles; }
function assignmentStatusLabel(status: DbStaffIssueAssignment["status"]) { return status === "in_progress" ? "In progress" : status === "fixed" ? "Marked fixed" : "Assigned"; }
function OfficialAssignmentCard({ assignment, open }: { assignment: DbStaffIssueAssignment; open: () => void }) {
  const staff = assignmentStaff(assignment);
  const name = staff?.display_name || staff?.username || "Verified staff";
  const phone = assignment.public_contact_phone;
  return <button className="p-official-assignment" type="button" onClick={open} aria-label="Open staff assignment">
    <span className="p-assignment-icon"><Icon name="shield"/></span>
    <div>
      <small>STAFF ASSIGNED</small>
      <strong>{name}</strong>
      {phone ? <p>{phone}</p> : <p>{assignmentStatusLabel(assignment.status)}</p>}
    </div>
  </button>;
}

function IssueCard({ issue, assignment, open, confirm, attachImage }: { issue: Issue; assignment?: DbStaffIssueAssignment; open: (issue: Issue) => void; confirm: () => void; attachImage?: (file: File) => void }) {
  const [confirming, setConfirming] = useState(false);
  const handleConfirm = () => {
    setConfirming(true);
    window.setTimeout(() => setConfirming(false), 700);
    confirm();
  };
  return <article className={"p-issue-card" + (issue.reporterIsStaff ? " official-staff" : "")}>
    <button className="p-issue-main" type="button" onClick={() => open(issue)} aria-label={"Open " + issue.title}>
      <div className="p-card-meta"><PriorityChip priority={issue.priority}/><span>{issue.createdAt}</span></div>
      <div className="p-post-identity">{issue.reporterImage ? <Avatar username={issue.reporterUsername || "member"} image={issue.reporterImage}/> : null}<span>{issue.instituteName || institute}</span><b>@{issue.reporterUsername || "verified_member"}</b>{issue.reporterIsStaff && <em className="p-official-staff-badge">Official staff</em>}</div>
      <h3>{issue.title}</h3><p>{issue.description}</p><Visual issue={issue}/>
      <div className="p-location-row"><span><Icon name="pin"/>{issue.location}</span><StatusChip status={issue.status}/></div>
    </button>
    {assignment && <OfficialAssignmentCard assignment={assignment} open={() => open(issue)}/>}
    <div className="p-card-actions"><button className={issue.confirmed ? "is-confirmed" : ""} type="button" onClick={handleConfirm} aria-live="polite"><Icon name="check"/>{confirming ? <img className="p-confirm-report-icon" src="/assets/inspectra-report-issue.svg" alt=""/> : issue.confirmed ? "Confirmed" : "Confirm"}<b>{issue.confirms}</b></button><button type="button" onClick={() => open(issue)}><Icon name="comment"/>Updates<b>{issue.comments}</b></button>{attachImage && <label className="p-card-image-upload"><Icon name="camera"/>Add photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) attachImage(file); }}/></label>}</div>
  </article>;
}

function InstituteUpdates({ username, image, instituteId, linkedIssue, onOpenIssue, onBack }: { username: string; image: string; instituteId?: string | null; linkedIssue: Issue; onOpenIssue: () => void; onBack: () => void }) {
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [messagesByGroup, setMessagesByGroup] = useState<Record<string, UpdateMessage[]>>({
    "announcements": [
      { id: 1, author: "Institute staff", text: "The weekly care and safety briefing will be held at 4:00 PM today.", time: "9:30 AM", official: true },
    ],
    "maintenance-safety": [
      { id: 2, author: "Meera S.", text: "The dining hall entrance is still wet after the morning cleaning.", time: "10:12 AM" },
      { id: 3, author: "Institute staff", text: "Maintenance has been assigned. Please use the side entrance until the floor is dry.", time: "10:18 AM", official: true },
      { id: 4, author: "Rahul V. · Inspector", text: "I will verify the repair during today’s inspection window.", time: "10:24 AM", official: true },
    ],
    "care-welfare": [
      { id: 5, author: "Care coordinator", text: "Please add any medicine availability concerns before the evening review.", time: "Yesterday", official: true },
    ],
    "food-ration": [
      { id: 6, author: "Kitchen team", text: "Tomorrow’s menu and supply update have been shared for review.", time: "Yesterday", official: true },
    ],
    "aasra-care-circle": [
      { id: 7, author: "Institute staff", text: "Welcome to Aasra Care Circle. Share verified welfare updates here.", time: "Yesterday", official: true },
    ],
  });
  const [draft, setDraft] = useState("");
  const [sendingCommunityMessage, setSendingCommunityMessage] = useState(false);
  const [showAttachments, setShowAttachments] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [detailsTab, setDetailsTab] = useState<"Media" | "Files" | "Members">("Media");
  const [communityScreen, setCommunityScreen] = useState<"closed" | "home" | "create" | "mine" | "share">("closed");
  const [communityName, setCommunityName] = useState("");
  const [communityTopic, setCommunityTopic] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [selectedCommunity, setSelectedCommunity] = useState<PrivateCommunity | null>(null);
  const [openFile, setOpenFile] = useState<UpdateMessage | null>(null);
  const [communities, setCommunities] = useState<PrivateCommunity[]>([]);
  const [membersByGroup, setMembersByGroup] = useState<Record<string, CommunityMember[]>>({});
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const asCommunity = async (community: { id: string; name: string; topic: string; invite_code: string; created_at: string; is_official: boolean; avatar_path?: string | null }) => ({ id: community.id, name: community.name, topic: community.topic, memberCount: 0, createdAt: relativeTime(community.created_at), inviteLink: shareableUrl(`?join=${encodeURIComponent(community.invite_code)}`), lastMessage: "No updates yet — begin a verified discussion.", lastUpdated: relativeTime(community.created_at), official: community.is_official, createdByMe: true, avatarPath: community.avatar_path ?? null, avatarImage: community.avatar_path ? await signedEvidenceUrl(community.avatar_path).catch(() => "") : "" });
  const refreshCommunities = useCallback(async () => {
    const items = await listMyCommunities();
    setCommunities(await Promise.all(items.map(asCommunity)));
  }, []);
  useEffect(() => { void refreshCommunities().catch((error) => console.error(error)); }, [refreshCommunities]);
  const groups = communities;
  const activeGroup = groups.find((group) => group.id === activeGroupId);
  const messages = activeGroupId ? messagesByGroup[activeGroupId] ?? [] : [];
  const communityMembers = activeGroupId ? membersByGroup[activeGroupId] ?? [] : [];
  const recentWhatsAppJoins = communityMembers.filter((member) => member.role === "member" && Date.now() - new Date(member.joinedAt).getTime() < 7 * 24 * 60 * 60 * 1000);

  const refreshCommunityMessages = async (communityId: string) => {
    const remote = await listCommunityMessages(communityId);
      const formatted = await Promise.all(remote.map(async (message, index) => {
        const profile = Array.isArray(message.profiles) ? message.profiles[0] : message.profiles;
        const [attachmentUrl, authorImage] = await Promise.all([message.attachment_path ? signedEvidenceUrl(message.attachment_path) : Promise.resolve(""), profile?.avatar_path ? signedEvidenceUrl(profile.avatar_path) : Promise.resolve("")]);
        const name = fileNameFromPath(message.attachment_path);
        const attachmentMissing = Boolean(message.attachment_path && !attachmentUrl);
        return { id: Date.now() + index, author: profile?.username ? `@${profile.username}` : profile?.display_name || "Verified member", text: message.body || "Shared an attachment", time: relativeTime(message.created_at), own: profile?.username === username, official: message.is_official, image: message.attachment_type === "image" && attachmentUrl ? attachmentUrl : undefined, fileName: message.attachment_type === "file" ? name : undefined, fileKind: message.attachment_type === "file" ? documentKind(name) : undefined, fileUrl: message.attachment_type === "file" && attachmentUrl ? attachmentUrl : undefined, attachmentMissing, authorImage: authorImage || undefined, eventType: message.body === "[community-photo-updated]" ? "community-photo-updated" as const : undefined };
      }));
    setMessagesByGroup((current) => ({ ...current, [communityId]: formatted }));
  };
  const refreshCommunityMembers = async (communityId: string) => {
    const remote = await listCommunityMembers(communityId);
    const formatted = await Promise.all(remote.map(async (member) => {
      const profile = Array.isArray(member.profiles) ? member.profiles[0] : member.profiles;
      const avatar = profile?.avatar_path ? await signedEvidenceUrl(profile.avatar_path) : "";
      return { id: member.user_id, username: profile?.username || "verified_member", displayName: profile?.display_name || "Verified member", image: avatar || undefined, joinedAt: member.approved_at || member.created_at, role: member.role };
    }));
    setMembersByGroup((current) => ({ ...current, [communityId]: formatted }));
  };
  useEffect(() => {
    if (!activeGroupId) return;
    void refreshCommunityMessages(activeGroupId).catch((error) => console.error(error));
    void refreshCommunityMembers(activeGroupId).catch((error) => console.error(error));
    const channel = subscribeToCommunityMessages(activeGroupId, () => { void refreshCommunityMessages(activeGroupId).catch((error) => console.error(error)); void refreshCommunities().catch((error) => console.error(error)); });
    return () => { void supabase.removeChannel(channel); };
  }, [activeGroupId, refreshCommunities]);
  useEffect(() => { if (!activeGroupId) void refreshCommunities().catch((error) => console.error(error)); }, [activeGroupId, refreshCommunities]);
  useEffect(() => { if (activeGroupId && showDetails) void refreshCommunityMembers(activeGroupId).catch((error) => console.error(error)); }, [activeGroupId, showDetails]);

  // Panels are intentionally transient: opening the private chat always starts clean.
  useEffect(() => {
    setShowAttachments(false);
    setShowEmojiPicker(false);
    setShowDetails(false);
    setCommunityScreen("closed");
  }, []);

  // Android reduces the visual viewport while the keyboard is open.
  // The chat shell uses this height so only messages shrink and scroll.
  useEffect(() => {
    const viewport = window.visualViewport;
    const syncHeight = () => document.documentElement.style.setProperty("--oculus-chat-height", `${viewport?.height ?? window.innerHeight}px`);
    syncHeight();
    viewport?.addEventListener("resize", syncHeight);
    window.addEventListener("orientationchange", syncHeight);
    return () => {
      viewport?.removeEventListener("resize", syncHeight);
      window.removeEventListener("orientationchange", syncHeight);
      document.documentElement.style.removeProperty("--oculus-chat-height");
    };
  }, []);

  const addMessage = (message: UpdateMessage) => {
    if (!activeGroupId) return;
    setMessagesByGroup((current) => ({ ...current, [activeGroupId]: [...(current[activeGroupId] ?? []), message] }));
  };
  const sendText = async () => {
    const body = draft.trim();
    if (!body || !activeGroupId || sendingCommunityMessage) return;
    setDraft("");
    if (composerRef.current) composerRef.current.style.height = "";
    setSendingCommunityMessage(true);
    try { await sendCommunityMessage(activeGroupId, body); await refreshCommunityMessages(activeGroupId); } catch (error) { setDraft(body); alert(error instanceof Error ? error.message : "Message could not be sent."); } finally { setSendingCommunityMessage(false); }
  };
  const selectImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setShowAttachments(false);
    setShowEmojiPicker(false);
    if (!activeGroupId) return;
    try { const path = await uploadEvidence(file, "community"); await sendCommunityMessage(activeGroupId, "Shared a photo update", { path, type: "image" }); await refreshCommunityMessages(activeGroupId); } catch (error) { alert(error instanceof Error ? error.message : "Photo could not be shared."); }
  };
  const selectCommunityAvatar = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !activeGroup) return;
    const communityId = activeGroup.id;
    const preview = URL.createObjectURL(file);
    setCommunities((current) => current.map((community) => community.id === communityId ? { ...community, avatarImage: preview } : community));
    try {
      const path = await uploadCommunityAvatar(communityId, file);
      const updated = await updateCommunityAvatar(communityId, path);
      const avatarImage = updated.avatar_path ? await signedEvidenceUrl(updated.avatar_path) : preview;
      setCommunities((current) => current.map((community) => community.id === communityId ? { ...community, avatarPath: updated.avatar_path ?? path, avatarImage } : community));
      await Promise.all([refreshCommunityMessages(communityId), refreshCommunities()]);
    } catch (error) {
      await refreshCommunities().catch(() => undefined);
      alert(error instanceof Error ? error.message : "Community photo could not be saved.");
    }
  };
  const selectFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setShowAttachments(false);
    setShowEmojiPicker(false);
    try {
      const path = await uploadEvidence(file, "community");
      if (activeGroupId) { await sendCommunityMessage(activeGroupId, "Shared a document", { path, type: "file" }); await refreshCommunityMessages(activeGroupId); }
    } catch (error) { alert(error instanceof Error ? error.message : "Document could not be shared."); }
  };
  const openSharedFile = (message: UpdateMessage) => { if (!message.attachmentMissing && message.fileUrl) setOpenFile(message); };
  const launchFile = () => {
    if (!openFile?.fileUrl) { alert("This older demo attachment is not available to open. Send it again to share it securely."); return; }
    window.open(openFile.fileUrl, "_blank", "noopener,noreferrer");
    setOpenFile(null);
  };
  const openMessageProfile = (author: string, own: boolean) => {
    if (own) { window.location.assign(`${window.location.origin}/?tab=profile`); return; }
    const handle = author.replace(/^@/, "").trim();
    if (author.startsWith("@") && handle) window.location.assign(`${window.location.origin}/?profile=${encodeURIComponent(handle)}`);
  };
  const insertEmoji = (emoji: string) => {
    setDraft((current) => `${current}${current ? " " : ""}${emoji}`);
    setShowEmojiPicker(false);
  };
  const broadcastQuickReply = (text: string) => { if (!activeGroupId) return; void sendCommunityMessage(activeGroupId, text).then(() => refreshCommunityMessages(activeGroupId)).catch((error) => alert(error instanceof Error ? error.message : "Message could not be sent.")); };
  const createCommunity = async () => {
    const name = communityName.trim();
    const topic = communityTopic.trim();
    if (!name || !topic) return;
    const workspaceId = instituteId ?? (await getMyInstitute())?.id;
    if (!workspaceId) { alert("Complete your institute setup before creating a community."); return; }
    let created;
    try { created = await createPrivateCommunity(workspaceId, name, topic); } catch (error) { alert(error instanceof Error ? error.message : "Community could not be created."); return; }
    const community: PrivateCommunity = await asCommunity(created);
    setCommunities((current) => [community, ...current]);
    setMessagesByGroup((current) => ({ ...current, [community.id]: [{ id: Date.now(), author: "You", text: `Welcome to ${name}. Invite verified members to begin the discussion.`, time: "Now", own: true }] }));
    setSelectedCommunity(community);
    setCommunityName("");
    setCommunityTopic("");
    setInviteCopied(false);
    setCommunityScreen("share");
  };
  const openCommunityShare = (community: PrivateCommunity) => {
    setSelectedCommunity(community);
    setInviteCopied(false);
    setCommunityScreen("share");
  };
  const copyInvite = async () => {
    if (!selectedCommunity) return;
    try { await navigator.clipboard?.writeText(selectedCommunity.inviteLink); } catch { /* The visible link remains available to copy manually. */ }
    setInviteCopied(true);
  };
  const shareInvite = () => {
    if (!selectedCommunity) return;
    void shareToWhatsApp(`Join the verified Inspectra community "${selectedCommunity.name}".\n${selectedCommunity.inviteLink}`);
  };
  const images = messages.filter((message) => message.image);
  const files = messages.filter((message) => message.fileName);

  const communityHub = communityScreen !== "closed" ? <div className="p-community-hub-overlay" role="dialog" aria-modal="true" aria-label="Private community management"><button className="p-community-hub-backdrop" type="button" aria-label="Close communities" onClick={() => setCommunityScreen("closed")}/><section className="p-community-hub">
    <header>{communityScreen === "home" ? <span className="p-hub-mark"><Icon name="community"/></span> : <button className="p-hub-back" type="button" onClick={() => setCommunityScreen("home")} aria-label="Back to community menu"><Icon name="arrow"/></button>}<div><p className="p-eyebrow">VERIFIED INSTITUTE</p><h2>{communityScreen === "home" ? "Private communities" : communityScreen === "create" ? "Create a community" : communityScreen === "mine" ? "My communities" : "Invite members"}</h2></div><button className="p-hub-close" type="button" onClick={() => setCommunityScreen("closed")} aria-label="Close communities"><Icon name="close"/></button></header>
    {communityScreen === "home" && <div className="p-hub-content"><p className="p-hub-intro">Create focused, private communities inside {institute}. Every member must be verified before joining.</p><button className="p-community-choice" type="button" onClick={() => setCommunityScreen("create")}><span><Icon name="report"/></span><div><strong>Create a community</strong><small>Set a name, purpose and verified member rule.</small></div><Icon name="arrow"/></button><button className="p-community-choice" type="button" onClick={() => setCommunityScreen("mine")}><span><Icon name="community"/></span><div><strong>My communities</strong><small>View your communities and their private invite links.</small></div><Icon name="arrow"/></button><div className="p-hub-privacy"><Icon name="shield"/><p>Invite links open a join request. They never add an unverified person directly.</p></div></div>}
    {communityScreen === "create" && <form className="p-community-form" onSubmit={(event) => { event.preventDefault(); void createCommunity(); }}><label><span>Community name</span><input value={communityName} onChange={(event) => setCommunityName(event.target.value)} maxLength={70} placeholder="e.g. Dining Hall Safety Circle"/></label><label><span>Purpose or topic</span><textarea value={communityTopic} onChange={(event) => setCommunityTopic(event.target.value)} maxLength={180} rows={3} placeholder="What can verified members post and discuss?"/><small>{communityTopic.length}/180</small></label><div className="p-google-gate"><Icon name="shield"/><div><strong>Verified Google / college email required</strong><span>New people can request access only after their email is verified.</span></div></div><button className="p-submit" type="submit" disabled={!communityName.trim() || !communityTopic.trim()}>Create private community <Icon name="arrow"/></button></form>}
    {communityScreen === "mine" && <div className="p-my-communities">{communities.map((community) => <button className="p-my-community" type="button" key={community.id} onClick={() => openCommunityShare(community)}><CommunityAvatar community={community} className="p-my-community-avatar"/><div><strong>{community.name}</strong><small>{community.memberCount} verified member{community.memberCount === 1 ? "" : "s"} · {community.createdAt}</small><em>{community.topic}</em></div><Icon name="arrow"/></button>)}</div>}
    {communityScreen === "share" && selectedCommunity && <div className="p-share-community"><CommunityAvatar community={selectedCommunity} className="p-share-avatar"/><p className="p-eyebrow">VERIFIED JOIN REQUEST</p><h3>{selectedCommunity.name}</h3><p>{selectedCommunity.topic}</p><div className="p-invite-link"><code>{selectedCommunity.inviteLink}</code><button type="button" onClick={copyInvite}>{inviteCopied ? "Copied" : "Copy"}</button></div><button className="p-submit" type="button" onClick={shareInvite}><Icon name="share"/> Share on WhatsApp</button><p className="p-share-note"><Icon name="shield"/> Anyone using this link must sign in with a verified Google or college email, then request access. The community owner approves join requests inside Inspectra.</p></div>}
  </section></div> : null;

  if (!activeGroup) return <section className="p-groups-screen" aria-label="Institute Updates community list">
    <header className="p-groups-header"><button type="button" onClick={onBack} aria-label="Back to Live Issues"><Icon name="arrow"/></button><div><p className="p-eyebrow">VERIFIED INSTITUTE</p><h2>Institute Updates</h2><small>{groups.length} private communities · verified members only</small></div><button type="button" onClick={() => setCommunityScreen("home")} aria-label="Create or view communities"><Icon name="community"/></button></header>
    <div className="p-groups-notice"><Icon name="shield"/><p>Choose a community to view updates and chat with verified members. New communities stay private to approved people.</p></div>
    <div className="p-directory-actions"><button type="button" onClick={() => setCommunityScreen("create")}><span><Icon name="report"/></span><div><strong>Create a community</strong><small>Start a private discussion community.</small></div><Icon name="arrow"/></button><button type="button" onClick={() => setCommunityScreen("mine")}><span><Icon name="community"/></span><div><strong>My communities</strong><small>Manage your communities and invite links.</small></div><Icon name="arrow"/></button></div>
    <p className="p-groups-label">COMMUNITIES YOU'RE IN</p>
    <div className="p-group-list">{groups.map((group) => <article className="p-community-row" key={group.id}><button className="p-group-row" type="button" onClick={() => { setActiveGroupId(group.id); setDraft(""); setShowAttachments(false); setShowEmojiPicker(false); setShowDetails(false); }}><CommunityAvatar community={group} className={group.official ? "official" : ""}/><div><strong>{group.name}{group.official && <em>OFFICIAL</em>}</strong><p>{group.lastMessage}</p><small>{group.memberCount} verified members · {group.topic}</small></div><time>{group.lastUpdated}</time></button></article>)}</div>
    {communityHub}
  </section>;

  return <section className="p-chat-screen" aria-label={`${activeGroup.name} community chat`}><div className="p-updates-shell">
    <header className="p-chat-header"><button className="p-chat-back" type="button" onClick={() => { setActiveGroupId(null); setShowAttachments(false); setShowEmojiPicker(false); setShowDetails(false); }} aria-label="Back to community list"><Icon name="arrow"/></button><label className="p-chat-community-avatar" title="Change community photo" aria-label="Change community photo"><CommunityAvatar community={activeGroup}/><span><Icon name="camera"/></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void selectCommunityAvatar(event)}/></label><div className="p-chat-heading"><h2>{activeGroup.name}</h2><small>{communityMembers.length || activeGroup.memberCount} members</small></div><button className="p-chat-community" type="button" onClick={() => openCommunityShare(activeGroup)} aria-label="Share community on WhatsApp"><Icon name="share"/></button><button className="p-chat-more" type="button" onClick={() => setShowDetails(true)} aria-label="Open community details"><Icon name="more"/></button></header>
    <div className="p-chat-thread">
      <p className="p-chat-day">TODAY</p>
      {recentWhatsAppJoins.map((member) => <div className="p-member-joined-event" key={`join-${member.id}`}><Avatar username={member.username} image={member.image}/><span><b>@{member.username}</b> joined using the verified WhatsApp link</span></div>)}
      {messages.map((message) => { if (message.eventType === "community-photo-updated") return <div className="p-community-photo-event" key={message.id}><Avatar username={message.author} image={message.authorImage}/><span><b>{message.author}</b> updated the community photo</span></div>; const canOpenProfile = Boolean(message.own || message.author.startsWith("@")); return <article className={message.own ? "p-chat-message own" : message.official ? "p-chat-message official" : "p-chat-message"} key={message.id}>
        {!message.own && (canOpenProfile ? <button className="p-message-profile" type="button" onClick={() => openMessageProfile(message.author, false)} aria-label={`Open ${message.author} profile`}><Avatar username={message.author} image={message.authorImage}/></button> : <Avatar username={message.author} image={message.authorImage}/>)}<div className="p-message-bubble">{!message.own && <strong>{message.author}{message.official && <em>OFFICIAL</em>}</strong>}<p>{message.text}</p>{message.image && <img src={message.image} alt="Shared chat update"/>}{message.attachmentMissing && !message.fileName && <span className="p-missing-media">This shared photo is no longer available.</span>}{message.fileName && <SharedFileCard message={message} open={() => openSharedFile(message)}/>}<time>{message.time}</time></div></article>; })}
      {sendingCommunityMessage && <article className="p-chat-message own p-community-typing" aria-label="Sending your community message"><div className="p-ai-typing-bubble" aria-hidden="true"><i/><i/><i/></div><Avatar username={`@${username}`} image={image}/></article>}
    </div>
    {showAttachments && <div className="p-attachment-sheet" role="dialog" aria-label="Community shortcuts"><label><Icon name="camera"/><span>Photo</span><input type="file" accept="image/*" onChange={selectImage}/></label><label><Icon name="camera"/><span>Camera</span><input type="file" accept="image/*" capture="environment" onChange={selectImage}/></label><label><Icon name="reports"/><span>Document</span><input type="file" accept=".pdf,.doc,.docx,.txt,.xlsx" onChange={selectFile}/></label><button className="p-attachment-quick" type="button" onClick={() => broadcastQuickReply("✅ I can confirm this issue.")}>✅<span>Confirm</span></button><button className="p-attachment-quick" type="button" onClick={() => broadcastQuickReply("🔧 Work has started on this issue.")}>🔧<span>Work started</span></button><button className="p-attachment-quick" type="button" onClick={() => broadcastQuickReply("📍 I am at the reported location.")}>📍<span>At location</span></button></div>}
    {showEmojiPicker && <div className="p-emoji-picker" role="dialog" aria-label="Choose an emoji">{["👍", "✅", "🙏", "⚠️", "📍", "📷", "🛠️", "💬"].map((emoji) => <button type="button" key={emoji} onClick={() => insertEmoji(emoji)} aria-label={`Add ${emoji} to message`}>{emoji}</button>)}</div>}
    <div className="p-chat-composer-row"><button className="p-chat-plus" type="button" onClick={() => { setShowAttachments(!showAttachments); setShowEmojiPicker(false); }} aria-label="Open community shortcuts">+</button><div className="p-chat-composer"><textarea ref={composerRef} value={draft} onChange={(event) => { setDraft(event.target.value); event.currentTarget.style.height = "auto"; event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 92)}px`; }} placeholder="Share a verified update" rows={1}/><button className="p-chat-emoji" type="button" onClick={() => { setShowEmojiPicker(!showEmojiPicker); setShowAttachments(false); }} aria-label="Open emoji picker"><Icon name="smile"/></button></div><button className="p-chat-action" type="button" onClick={() => void sendText()} disabled={!draft.trim() || sendingCommunityMessage} aria-label="Send update"><Icon name="arrow"/></button></div>
    {communityHub}
    {openFile && <div className="p-file-open-overlay" role="dialog" aria-modal="true" aria-label="Open shared document"><button type="button" onClick={() => setOpenFile(null)} aria-label="Close file options"/><section><span className={`p-file-badge p-file-${openFile.fileKind || documentKind(openFile.fileName || "")}`}>{documentLabel(openFile.fileKind || documentKind(openFile.fileName || ""))}</span><h3>{openFile.fileName}</h3><p>Open this verified document using an app on your device.</p><button className="p-submit" type="button" onClick={launchFile}>Open file <Icon name="arrow"/></button><button className="p-file-cancel" type="button" onClick={() => setOpenFile(null)}>Cancel</button></section></div>}
    {showDetails && <div className="p-chat-details-overlay" role="dialog" aria-label="Institute Update details"><button className="p-details-backdrop" type="button" onClick={() => setShowDetails(false)} aria-label="Close details"/><section className="p-chat-details"><header><div><p className="p-eyebrow">INSTITUTE UPDATES</p><h2>{detailsTab === "Members" ? "Community members" : "Shared media"}</h2></div><button type="button" onClick={() => setShowDetails(false)} aria-label="Close"><Icon name="close"/></button></header><div className="p-details-tabs">{(["Media", "Files", "Members"] as const).map((tab) => <button className={detailsTab === tab ? "selected" : ""} type="button" key={tab} onClick={() => setDetailsTab(tab)}>{tab === "Media" ? `Photos (${images.length})` : tab === "Files" ? `Files (${files.length})` : "Members"}</button>)}</div>{detailsTab === "Media" && <div className="p-details-content">{images.length ? <div className="p-media-grid">{images.map((message) => <img src={message.image} alt="Shared update" key={message.id}/>)}</div> : <p>No shared photos yet. Photos sent to this group appear here for its verified members.</p>}</div>}{detailsTab === "Files" && <div className="p-details-content p-shared-files-list">{files.length ? files.map((message) => <SharedFileCard key={message.id} message={message} open={() => openSharedFile(message)}/>) : <p>No shared files yet. Documents sent to this group appear here for its verified members.</p>}</div>}{detailsTab === "Members" && <div className="p-details-content p-community-about"><section className="p-joined-members"><header><div><p className="p-eyebrow">JOINED MEMBERS</p><h3>{communityMembers.length} verified member{communityMembers.length === 1 ? "" : "s"}</h3></div><span>{communityMembers.length}</span></header><div className="p-member-scroll">{communityMembers.length ? communityMembers.map((member) => <article className="p-member-row" key={member.id}><Avatar username={member.username} image={member.image}/><div><strong>@{member.username}</strong><small>{member.role === "owner" ? "Community owner" : `Joined via WhatsApp invite · ${relativeTime(member.joinedAt)}`}</small></div></article>) : <p>No approved members are visible yet. Verified members who join with the WhatsApp link will appear here.</p>}</div></section></div>}</section></div>}
  </div></section>;
}

function LiveIssues({ issues, assignments, open, confirm, report, username, image, instituteId, instituteName, sampleConfirmedById, demoReflections, onUpdateModeChange }: { issues: Issue[]; assignments: DbStaffIssueAssignment[]; open: (issue: Issue) => void; confirm: (id: string) => void; report: () => void; username: string; image: string; instituteId?: string | null; instituteName: string; sampleConfirmedById: Record<string, boolean>; demoReflections: DbIssueReflection[]; onUpdateModeChange: (active: boolean) => void }) {
  const [filter, setFilter] = useState<"Live" | "Recent" | "Unresolved">("Live");
  const [sampleImage, setSampleImage] = useState("");
  const [, setAssignTick] = useState(0);
  const [view, setView] = useState<"issues" | "updates">(
    new URLSearchParams(window.location.search).get("view") === "updates" ? "updates" : "issues"
  );
  useEffect(() => {
    onUpdateModeChange(view === "updates");
    return () => onUpdateModeChange(false);
  }, [onUpdateModeChange, view]);
  useEffect(() => {
    const refresh = () => setAssignTick((value) => value + 1);
    window.addEventListener(demoAssignmentEvent, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(demoAssignmentEvent, refresh); window.removeEventListener("storage", refresh); };
  }, []);
  const display = issues.filter((issue) => {
    if (filter === "Recent") return true;
    if (filter === "Unresolved") return issue.status !== "Resolved";
    const liveUntil = issue.liveUntil ? new Date(issue.liveUntil).getTime() : Number.POSITIVE_INFINITY;
    return issue.status !== "Resolved" && liveUntil > Date.now();
  });
  const demoIssues: Issue[] = demoLiveIssues.map((item, index) => ({
    id: item.id, title: item.title, description: item.description, category: item.category, priority: item.priority, status: demoAssignmentFor(item.id) ? "Assigned" : "Reported", location: item.location, createdAt: item.createdAt, confirms: sampleConfirmedById[item.id] ? item.confirms + 1 : item.confirms, comments: item.comments + demoReflections.filter((reflection) => reflection.issue_id === item.id).length, confirmed: Boolean(sampleConfirmedById[item.id]), tone: index % 2 ? "cream" : "sage", instituteName, reporterUsername: item.reporterUsername, reporterDisplayName: item.reporterName, reporterImage: DEMO_AVATAR, photo: item.id === "demo-live-1" && sampleImage ? sampleImage : item.photo
  }));
  const assignmentsByIssue = new Map(assignments.map((assignment) => [assignment.issue_id, assignment]));
  const visibleIssues = [...demoIssues, ...display.filter((issue) => !isDemoLiveIssue(issue.id))];
  const cardAssignment = (issue: Issue) => {
    const demo = demoAssignmentFor(issue.id);
    if (demo) return { id: "demo-assign-" + demo.issueId, issue_id: demo.issueId, institute_id: instituteId || "demo", staff_id: demo.staffId, assigned_by: demo.staffId, status: "assigned" as const, public_contact_phone: demo.staffPhone, assignment_note: "Assigned to " + demo.staffName, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), profiles: { username: demo.staffName, display_name: demo.staffName, avatar_path: null } };
    return isDemoLiveIssue(issue.id) ? undefined : assignmentsByIssue.get(issue.id);
  };
  if (view === "updates") return <InstituteUpdates username={username} image={image} instituteId={instituteId} linkedIssue={issues[0] || demoIssues[0]} onOpenIssue={() => open(issues[0] || demoIssues[0])} onBack={() => setView("issues")}/>;
  return <section className="p-screen p-live-screen">
    <div className="p-institute-band"><div><p className="p-eyebrow">VERIFIED INSTITUTE</p><h2>{instituteName}</h2><p>Campus pin saved · private updates for verified stakeholders</p></div><span><Icon name="shield"/></span></div>
    <div className="p-title-row"><div><p className="p-eyebrow">REAL-TIME MONITORING</p><h1>{view === "issues" ? "Live Issues" : "Institute Updates"}</h1></div><button className="p-round-button" type="button" onClick={report} aria-label="Report an issue"><Icon name="report"/></button></div>
    <div className="p-private-note"><Icon name="shield"/><span>Visible only to verified people linked to this institute.</span></div>
    <div className="p-community-switch" role="tablist"><button className="selected" type="button">Live Issues</button><button type="button" onClick={() => setView("updates")}>Institute Updates</button></div>
    <div className="p-filter-tabs" role="tablist">{(["Live", "Recent", "Unresolved"] as const).map((item) => <button className={filter === item ? "selected" : ""} key={item} type="button" onClick={() => setFilter(item)}>{item}</button>)}</div><div className="p-issue-list">{visibleIssues.map((issue) => <IssueCard key={issue.id} issue={issue} assignment={cardAssignment(issue)} open={() => open(issue)} confirm={() => void confirm(issue.id)} attachImage={issue.id === "demo-live-1" ? (file) => setSampleImage(URL.createObjectURL(file)) : undefined}/>)}</div>
  </section>;
}

function ReportIssue({ username, instituteName, savedCampus, back, publish }: { username: string; instituteName: string; savedCampus: CampusSelection | null; back: () => void; publish: (issue: Issue, photoFile?: File) => Promise<void> }) {
  const [location, setLocation] = useState(""); const [category, setCategory] = useState(categories[0]); const [priority, setPriority] = useState<Priority>("Medium"); const [description, setDescription] = useState(""); const [photo, setPhoto] = useState(""); const [photoName, setPhotoName] = useState(""); const [photoFile, setPhotoFile] = useState<File | undefined>(); const [reportPoint, setReportPoint] = useState<CampusSelection | null>(savedCampus); const [mapOpen, setMapOpen] = useState(false); const [gpsBusy, setGpsBusy] = useState(false);
  const ready = Boolean(location.trim() && description.trim());
  const selectPhoto = (event: React.ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; if (!file) return; setPhoto(URL.createObjectURL(file)); setPhotoName(file.name); setPhotoFile(file); event.target.value = ""; };
  const useCurrentGps = () => { if (!navigator.geolocation) { alert("Location is unavailable on this device. Use the map to place a pin."); return; } setGpsBusy(true); navigator.geolocation.getCurrentPosition((position) => { const selection = { name: "Current report location", address: "GPS pin captured", latitude: position.coords.latitude, longitude: position.coords.longitude }; setReportPoint(selection); setLocation((current) => current || selection.name); setGpsBusy(false); }, () => { setGpsBusy(false); alert("Allow location permission or choose the pin on the map."); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }); };
  const submit = () => { if (!ready) return; void publish({id: `local-${Date.now()}`, title: category + " at " + location.trim(), description: description.trim(), category, priority, status: "Reported", location: location.trim(), createdAt: "Just now", confirms: 0, comments: 0, tone: "sage", mine: true, photo, instituteName, latitude: reportPoint?.latitude ?? null, longitude: reportPoint?.longitude ?? null}, photoFile); };
  return <section className="p-screen p-report-screen"><div className="p-detail-top"><button className="p-back" type="button" onClick={back} aria-label="Back"><Icon name="arrow"/></button><div><p className="p-eyebrow">SECURE REPORT</p><h1>Report an issue</h1></div></div><div className="p-report-note"><Icon name="shield"/><p>Your report reaches the verified institute team and PMU review queue.</p></div><div className="p-form-card">
    <label><span>Institute</span><div className="p-saved-institute"><Icon name="shield"/><div><strong>{instituteName}</strong><small>Saved on your Inspectra profile</small></div></div></label>
    <label><span>Specific location</span><input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Dining hall, ground floor"/></label>
    <div className="p-report-location-actions"><button className={reportPoint ? "p-gps ready" : "p-gps"} type="button" onClick={useCurrentGps}><Icon name="pin"/>{gpsBusy ? "Finding GPS…" : reportPoint ? "Report pin ready" : "Capture current GPS"}</button><button className="p-map-report-button" type="button" onClick={() => setMapOpen(true)}><Icon name="pin"/>Choose on map</button></div>{reportPoint && <p className="p-report-pin-preview"><Icon name="pin"/>{reportPoint.name}{reportPoint.address ? ` · ${reportPoint.address}` : ""}</p>}
    <label><span>Category</span><select value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
    <fieldset><legend>Priority</legend><div className="p-priority-select">{(["Low", "Medium", "High", "Urgent"] as Priority[]).map((item) => <button className={priority === item ? "selected " + item.toLowerCase() : ""} type="button" key={item} onClick={() => setPriority(item)}>{item}</button>)}</div></fieldset>
    <label><span>What happened?</span><textarea value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} placeholder="Describe the issue clearly. Do not include a resident’s private information." rows={5}/><small>{description.length}/500</small></label>
    {photo && <div className="p-upload-preview"><img src={photo} alt="Selected evidence"/><div><strong>Evidence ready</strong><small>{photoName}</small></div><button type="button" onClick={() => {setPhoto(""); setPhotoName(""); setPhotoFile(undefined);}} aria-label="Remove image"><Icon name="close"/></button></div>}
    <div className="p-evidence-buttons"><label><Icon name="camera"/>Add photo<input type="file" accept="image/*" onChange={selectPhoto}/></label><label><Icon name="camera"/>Take photo<input type="file" accept="image/*" capture="environment" onChange={selectPhoto}/></label></div>
    <button className="p-submit" disabled={!ready} type="button" onClick={submit}>Post to Live Issues <Icon name="arrow"/></button><p className="p-form-foot">Posting as @{username} · Evidence and timestamps stay in the verification record.</p>
  </div>{mapOpen && <CampusMapPicker initial={reportPoint} onClose={() => setMapOpen(false)} onSave={(selection) => { setReportPoint(selection); setLocation((current) => current || selection.name); setMapOpen(false); }}/>}</section>;
}

function MyReports({ issues, open, report }: { issues: Issue[]; open: (issue: Issue) => void; report: () => void }) {
  const mine = issues.filter((item) => item.mine);
  return <section className="p-screen p-reports-screen"><div className="p-title-row"><div><p className="p-eyebrow">YOUR ACCOUNTABILITY RECORD</p><h1>My Reports</h1></div><button className="p-round-button" type="button" onClick={report}><Icon name="report"/></button></div><div className="p-score-card"><div><span>Open reports</span><strong>{mine.filter((item) => item.status !== "Resolved").length}</strong></div><div><span>Verified resolved</span><strong>{mine.filter((item) => item.status === "Resolved").length}</strong></div><p>Every status update stays visible in your report history.</p></div><div className="p-issue-list">{mine.length ? mine.map((issue) => <IssueCard key={issue.id} issue={issue} open={() => open(issue)} confirm={() => undefined}/>) : <div className="p-empty"><Icon name="reports"/><h2>No reports yet</h2><p>Use Report Issue to securely alert your institute team.</p><button type="button" onClick={report}>Report an issue</button></div>}</div></section>;
}

function ClarusAssistant({ username, report, back }: { username: string; report: () => void; back: () => void }) {
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<DbAiMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [showActions, setShowActions] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    void listAiMessages()
      .then((items) => { if (alive) setMessages(items); })
      .catch(() => { if (alive) setError("AI chat will be ready after the database update."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const thread = threadRef.current;
    if (!thread) return;
    const frame = window.requestAnimationFrame(() => {
      thread.scrollTo({ top: thread.scrollHeight, behavior: messages.length ? "smooth" : "auto" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, messages, sending]);

  const ask = async (value = draft) => {
    const clean = value.trim();
    if (!clean || sending) return;
    setDraft("");
    setShowActions(false);
    setShowEmoji(false);
    if (composerRef.current) composerRef.current.style.height = "";
    setSending(true);
    setError("");
    const localUser: DbAiMessage = { id: `local-user-${Date.now()}`, conversation_id: "local", sender: "user", body: clean, created_at: new Date().toISOString() };
    setMessages((current) => [...current, localUser]);
    try {
      const answer = await sendAiMessage(clean);
      setMessages((current) => [...current, answer]);
    } catch (nextError) {
      setMessages((current) => current.filter((message) => message.id !== localUser.id));
      setDraft(clean);
      setError(nextError instanceof Error ? "AI chat is unavailable. Confirm the SQL update and Edge Function deployment." : "AI chat is unavailable right now.");
    } finally {
      setSending(false);
    }
  };

  const insertEmoji = (emoji: string) => {
    setDraft((current) => `${current}${current ? " " : ""}${emoji}`);
    setShowEmoji(false);
    composerRef.current?.focus();
  };
  const displayMessages = messages.length ? messages : [{ id: "welcome", conversation_id: "welcome", sender: "assistant" as const, body: `Hi @${username}. I’m Inspectra AI. I can help with a campus report, explain an update, or have a normal respectful conversation.`, created_at: new Date().toISOString() }];

  return <section className="p-chat-screen p-ai-fullscreen" aria-label="Inspectra AI chat">
    <div className="p-updates-shell">
      <header className="p-chat-header p-ai-header">
        <button className="p-chat-back" type="button" onClick={back} aria-label="Back to Live Issues"><Icon name="arrow"/></button>
        <span className="p-ai-fixed-avatar"><img src="/assets/inspectra-header-mark.png" alt="Inspectra AI"/></span>
        <div className="p-chat-heading"><h2>Inspectra AI</h2><small>Online</small></div>
      </header>
      <div className="p-chat-thread p-ai-thread" ref={threadRef} aria-live="polite">
        <p className="p-chat-day">TODAY</p>
        {loading ? <p className="p-ai-loading">Loading your private chat…</p> : displayMessages.map((message) => <article className={message.sender === "user" ? "p-chat-message own" : "p-chat-message"} key={message.id}>
          {message.sender === "assistant" && <span className="p-ai-message-avatar"><img src="/assets/inspectra-header-mark.png" alt=""/></span>}
          <div className="p-message-bubble">{message.sender === "assistant" && <strong>Inspectra AI</strong>}<p>{message.body}</p><time>{message.sender === "assistant" ? "Inspectra AI" : `@${username}`}</time></div>
        </article>)}
        {sending && <article className="p-chat-message p-ai-typing" aria-label="Inspectra AI is typing">
          <span className="p-ai-message-avatar"><img src="/assets/inspectra-header-mark.png" alt=""/></span>
          <div className="p-ai-typing-bubble" aria-hidden="true"><i/><i/><i/></div>
        </article>}
      </div>
      {showActions && <div className="p-ai-quick-actions" role="dialog" aria-label="Inspectra AI shortcuts"><button type="button" onClick={() => void ask("Help me write a clear issue report")}>Write a report</button><button type="button" onClick={() => void ask("Which category and priority should I choose?")}>Choose priority</button><button type="button" onClick={() => void ask("Explain the current issue status")}>Explain status</button><button type="button" onClick={report}>Open report form</button></div>}
      {showEmoji && <div className="p-emoji-picker p-ai-emoji-picker" role="dialog" aria-label="Choose an emoji">{["👍", "✅", "🙏", "⚠️", "📍", "📷", "🛠️", "💬"].map((emoji) => <button type="button" key={emoji} onClick={() => insertEmoji(emoji)} aria-label={`Add ${emoji} to message`}>{emoji}</button>)}</div>}
      {error && <p className="p-ai-error" role="alert">{error}</p>}
      <div className="p-chat-composer-row p-ai-composer-row">
        <button className="p-chat-plus" type="button" onClick={() => { setShowActions(!showActions); setShowEmoji(false); }} aria-label="Open Inspectra AI shortcuts">+</button>
        <div className="p-chat-composer"><textarea ref={composerRef} value={draft} onChange={(event) => { setDraft(event.target.value); event.currentTarget.style.height = "auto"; event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 92)}px`; }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void ask(); } }} placeholder="Message Inspectra AI" rows={1}/><button className="p-chat-emoji" type="button" onClick={() => { setShowEmoji(!showEmoji); setShowActions(false); }} aria-label="Open emoji picker"><Icon name="smile"/></button></div>
        <button className="p-chat-action" type="button" onClick={() => void ask()} disabled={!draft.trim() || sending} aria-label="Send message"><Icon name="arrow"/></button>
      </div>
    </div>
  </section>;
}

type ProfileFields = { username: string; displayName: string; bio: string; avatarPath: string | null; pronouns: string; linkUrl: string; bannerText: string; gender: string; instituteName: string; studentUin: string; departmentName: string; campusName: string; campusAddress: string; locationVisibility: "public" | "connections" | "hidden" };
type CampusSelection = { name: string; address: string; latitude: number; longitude: number; placeId?: string };

const unsafeUsernameParts = ["fuck", "shit", "bitch", "cunt", "dick", "pussy", "porn", "nude", "rape", "terror", "bomb", "suicide"];
function localUsernameMessage(value: string) { return unsafeUsernameParts.some((part) => value.includes(part)) ? "Please choose an appropriate username." : ""; }
function usernameErrorMessage(error: unknown) {
  const message = typeof error === "object" && error && "message" in error ? String((error as { message?: string }).message || "") : "";
  if (/USERNAME_TAKEN|duplicate key|profiles_username_key/i.test(message)) return "This username already exists. Please choose another one.";
  if (/USERNAME_NOT_APPROPRIATE/i.test(message)) return "Please choose an appropriate username.";
  if (/USERNAME_INVALID/i.test(message)) return "Use 3–30 letters, numbers or underscores only.";
  if (/VERIFICATION_INFORMATION_MISMATCH/i.test(message)) return "Verification information mismatch. Check your institute and UIN marker.";
  if (/STUDENT_UIN_INVALID/i.test(message)) return "Enter a valid Student UIN.";
  if (/DEPARTMENT_INVALID/i.test(message)) return "Enter your department name.";
  if (/STAFF_CODE_INVALID/i.test(message)) return "This staff access code is invalid, expired or already used.";
  if (/set_my_campus|schema cache/i.test(message)) return "Campus setup needs the latest database update. Run the supplied SQL once, then tap Continue again.";
  return message || "That username is not available. Please choose another one.";
}

function EmptyReportsArt() { return <svg className="p-empty-reports-art" viewBox="0 0 320 260" aria-label="No reports illustration"><path d="M97 163 144 107l78 20-20 89-82-3Z" fill="#fff" stroke="currentColor" strokeWidth="7"/><path d="m146 109 42-50 32 27-32 50" fill="#b4cd93" stroke="currentColor" strokeWidth="7"/><path d="M179 46c15-22 48-13 49 13 1 23-22 31-42 22" fill="#e87528" stroke="currentColor" strokeWidth="7"/><circle cx="164" cy="82" r="17" fill="#fbf5b7" stroke="currentColor" strokeWidth="7"/><path d="M109 180c-35 15-57-3-53-24 5-20 28-14 47 6M211 190c35 11 57-11 49-29-8-18-30-8-47 9" fill="#e87528" stroke="currentColor" strokeWidth="7"/><path d="M206 123c38 8 51 40 34 65l-37-21" fill="#437a5b" stroke="currentColor" strokeWidth="7"/><path d="M83 116c-20 0-30-17-20-29 10-12 29-1 36 14" fill="#e87528" stroke="currentColor" strokeWidth="7"/></svg>; }
function EmptyReports({ shared = false }: { shared?: boolean }) { const [imageFailed, setImageFailed] = useState(false); return <div className="p-empty-reports">{imageFailed ? <EmptyReportsArt/> : <img src="/assets/oculus-no-reports.png" alt="" onError={() => setImageFailed(true)}/>}<h2>No reports yet</h2><p>{shared ? "No issue reports have been shared by this member." : "When you report an issue, its image and update card will appear here."}</p></div>; }

function ProfileContentTabs({ value, onChange }: { value: "posts" | "reflections"; onChange: (value: "posts" | "reflections") => void }) {
  return <div className="p-profile-content-tabs" role="tablist" aria-label="Profile content">
    <button className={value === "posts" ? "selected" : ""} type="button" role="tab" aria-selected={value === "posts"} onClick={() => onChange("posts")}><Icon name="grid"/><span>Posts</span></button>
    <button className={value === "reflections" ? "selected" : ""} type="button" role="tab" aria-selected={value === "reflections"} onClick={() => onChange("reflections")}><Icon name="comment"/><span>Reflections</span></button>
  </div>;
}

function ReflectionGallery({ reflections, issues, onOpenIssue, shared = false }: { reflections: DbIssueReflection[]; issues: Issue[]; onOpenIssue: (issue: Issue) => void; shared?: boolean }) {
  if (!reflections.length) return <div className="p-reflection-gallery-empty"><Icon name="comment"/><h2>No reflections yet</h2><p>{shared ? "This member has not added a reflection yet." : "Your image and text reflections on reports will appear here."}</p></div>;

  return <div className="p-reflection-profile-grid" aria-label="Reflections">
    {reflections.map((reflection) => {
      const issue = issues.find((item) => item.id === reflection.issue_id);
      const issueTitle = issue?.title || reflection.issue_title || "Original report";
      const imageUrl = reflection.media_urls?.[0];
      const mediaCount = reflection.media_urls?.length ?? 0;
      return <button className="p-reflection-profile-tile" type="button" key={reflection.id} disabled={!issue} onClick={() => issue && onOpenIssue(issue)} aria-label={issue ? "Open reflection on " + issue.title : "Reflection"}>
        {imageUrl ? <img src={imageUrl} alt="Reflection evidence"/> : <div className="p-reflection-tile-text"><Icon name="comment"/><p>{reflection.body}</p></div>}
        {mediaCount > 1 && <span className="p-reflection-media-count">+{mediaCount - 1}</span>}
        <span className="p-reflection-post-link">{issueTitle}</span>
        <span className="p-reflection-tile-meta">{relativeTime(reflection.created_at)}</span>
      </button>;
    })}
  </div>;
}

function Profile({ profile, image, issues, reflections, setImage, onSave, onOpenIssue, onRepost, onWorkDone, onActivateStaff, onLogout = signOut, darkMode, onDarkModeChange }: {
  profile: ProfileFields; image: string; issues: Issue[]; reflections: DbIssueReflection[]; setImage: (value: string) => void;
  onSave: (input: ProfileFields) => Promise<void>; onOpenIssue: (issue: Issue) => void; onRepost: (issueId: string) => Promise<void>;
  onWorkDone: (issueId: string, note: string, proof?: File) => Promise<void>; onActivateStaff: (code: string) => Promise<void>; onLogout?: () => Promise<void>; darkMode: boolean; onDarkModeChange: (next: boolean) => void
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ProfileFields>(profile);
  const [saving, setSaving] = useState(false);
  const [settingsPage, setSettingsPage] = useState(false);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [contentTab, setContentTab] = useState<"posts" | "reflections">("posts");
  const [selectedReport, setSelectedReport] = useState<Issue | null>(null);
  const [workFormOpen, setWorkFormOpen] = useState(false);
  const [workNote, setWorkNote] = useState("");
  const [workProof, setWorkProof] = useState<File | null>(null);
  const [workPreview, setWorkPreview] = useState("");
  const [reportActionBusy, setReportActionBusy] = useState(false);
  const [reportActionError, setReportActionError] = useState("");
  const [staffCode, setStaffCode] = useState("");
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffMessage, setStaffMessage] = useState("");

  useEffect(() => setForm(profile), [profile]);
  const update = (key: keyof ProfileFields, value: string | null) => setForm((current) => ({ ...current, [key]: value }));
  const reportPosts = issues.filter((item) => item.mine);
  const updatePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImage(URL.createObjectURL(file));
    try {
      const avatarPath = await uploadEvidence(file, "avatars");
      const next = { ...form, avatarPath };
      setForm(next);
      await onSave(next);
    } catch (error) {
      alert(error instanceof Error ? error.message : "Profile photo could not upload.");
    }
  };
  const save = async () => {
    setSaving(true);
    try { await onSave(form); setEditing(false); }
    catch (error) { alert(error instanceof Error ? error.message : "Profile could not be saved."); }
    finally { setSaving(false); }
  };
  const share = async () => {
    const url = shareableUrl(`?profile=${encodeURIComponent(profile.username)}`);
    await shareToWhatsApp(`See @${profile.username} on Inspectra: ${url}`);
  };
  const closeReportActions = () => {
    setSelectedReport(null); setWorkFormOpen(false); setWorkNote(""); setWorkProof(null); setWorkPreview(""); setReportActionError("");
  };
  const chooseWorkProof = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    setWorkProof(file);
    setWorkPreview(URL.createObjectURL(file));
  };
  const runRepost = async () => {
    if (!selectedReport || reportActionBusy) return;
    setReportActionBusy(true); setReportActionError("");
    try { await onRepost(selectedReport.id); closeReportActions(); }
    catch (error) { setReportActionError(error instanceof Error ? error.message : "This report could not be reposted."); }
    finally { setReportActionBusy(false); }
  };
  const runWorkDone = async () => {
    if (!selectedReport || reportActionBusy || (!workNote.trim() && !workProof)) return;
    setReportActionBusy(true); setReportActionError("");
    try { await onWorkDone(selectedReport.id, workNote.trim(), workProof ?? undefined); closeReportActions(); }
    catch (error) { setReportActionError(error instanceof Error ? error.message : "The work update could not be submitted."); }
    finally { setReportActionBusy(false); }
  };
  const activateStaff = async () => {
    if (!staffCode.trim() || staffBusy) return;
    setStaffBusy(true); setStaffMessage("");
    try { await onActivateStaff(staffCode.trim().toUpperCase()); setStaffCode(""); setStaffMessage("Staff access activated. Open the operations grid in the header."); }
    catch (error) { setStaffMessage(usernameErrorMessage(error)); }
    finally { setStaffBusy(false); }
  };

  if (settingsPage) return <section className="p-screen p-profile-screen p-clarus-settings-page">
    <header className="p-profile-header"><div className="p-profile-brand"><span><img src="/assets/inspectra-header-mark.png" alt=""/></span><strong>Inspectra</strong></div><button className="p-settings-back" type="button" onClick={() => setSettingsPage(false)} aria-label="Back to profile"><Icon name="arrow"/></button></header>
    <main className="p-settings-page-content"><p className="p-eyebrow">INSPECTRA SETTINGS</p><h1>Settings</h1><section className="p-settings-list">
      <button className="p-settings-option p-logout-option" type="button" onClick={() => void onLogout()}><span><Icon name="logout"/></span><div><strong>Log out</strong><small>Sign out from this Google account</small></div><Icon name="arrow"/></button>
      <button className="p-settings-option" type="button" role="switch" aria-checked={darkMode} onClick={() => onDarkModeChange(!darkMode)}><span><Icon name="theme"/></span><div><strong>Dark mode</strong><small>{darkMode ? "Premium dark theme is on" : "Use the light Inspectra canvas"}</small></div><span className={darkMode ? "p-theme-toggle on" : "p-theme-toggle"} aria-hidden="true"><b/><em>{darkMode ? "On" : "Off"}</em></span></button>
    </section></main>
    <section className="p-staff-access-settings"><p className="p-eyebrow">STAFF DEMO ACCESS</p><h2>Activate verified staff tools</h2><p>Use the code issued by your institute. It is verified by Supabase and never stored in the app.</p><label><span>Staff access code</span><input value={staffCode} onChange={(event) => setStaffCode(event.target.value.toUpperCase())} placeholder="Enter staff code" maxLength={80}/></label><button type="button" disabled={!staffCode.trim() || staffBusy} onClick={() => void activateStaff()}>{staffBusy ? "Verifying…" : "Activate staff access"}</button>{staffMessage && <output role="status">{staffMessage}</output>}</section>
  </section>;

  if (editing) return <section className="p-screen p-edit-profile">
    <div className="p-detail-top"><button className="p-back" type="button" onClick={() => { setForm(profile); setEditing(false); }}><Icon name="arrow"/></button><div><p className="p-eyebrow">YOUR ACCOUNT</p><h1>Edit profile</h1></div></div>
    <div className="p-edit-fields">
      <label><span>Name</span><input value={form.displayName} onChange={(event) => update("displayName", event.target.value)} maxLength={60}/></label>
      <label><span>Username</span><input value={form.username} onChange={(event) => update("username", event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} maxLength={30}/></label>
      <label><span>Institute / organization</span><input value={form.instituteName} onChange={(event) => update("instituteName", event.target.value)} maxLength={140}/></label>
      <label><span>Campus label</span><input value={form.campusName} onChange={(event) => update("campusName", event.target.value)} placeholder="Optional campus or locality" maxLength={160}/></label>
      <label><span>Location visibility</span><select value={form.locationVisibility} onChange={(event) => update("locationVisibility", event.target.value)}><option value="public">Public</option><option value="connections">Connections only</option><option value="hidden">Hidden</option></select><small>Exact coordinates are never shown on your profile.</small></label>
      <label><span>Pronouns</span><input value={form.pronouns} onChange={(event) => update("pronouns", event.target.value)} placeholder="Optional" maxLength={40}/></label>
      <label><span>Bio</span><textarea value={form.bio} onChange={(event) => update("bio", event.target.value)} maxLength={160} rows={3}/><small>{form.bio.length}/160</small></label>
      <label><span>Link</span><input value={form.linkUrl} onChange={(event) => update("linkUrl", event.target.value)} placeholder="https://..." maxLength={240}/></label>
      <label><span>Banner</span><input value={form.bannerText} onChange={(event) => update("bannerText", event.target.value)} placeholder="Optional profile banner" maxLength={80}/></label>
      <label><span>Gender</span><select value={form.gender} onChange={(event) => update("gender", event.target.value)}><option value="">Prefer not to say</option><option>Female</option><option>Male</option><option>Non-binary</option><option>Other</option></select></label>
      <button className="p-submit" type="button" disabled={saving || form.username.length < 3} onClick={() => void save()}>{saving ? "Saving…" : "Save profile"}<Icon name="check"/></button>
    </div>
  </section>;

  return <section className="p-screen p-profile-screen">
    <header className="p-profile-header"><div className="p-profile-brand"><span><img src="/assets/inspectra-header-mark.png" alt=""/></span><strong>Inspectra</strong></div><button type="button" onClick={() => setSettingsPage(true)} aria-label="Open Inspectra settings"><Icon name="settings"/></button></header>
    <div className="p-profile-institute p-profile-institute-header"><span><Icon name="shield"/></span><div><small>OFFICIAL INSTITUTE</small><strong>{profile.instituteName || "Institute pending"}</strong></div>{(profile.studentUin || profile.departmentName) && <button className="p-identity-info-button" type="button" onClick={() => setIdentityOpen(true)} aria-label="View verified identity"><Icon name="info"/></button>}</div>
    <div className="p-social-profile-top">
      <label className="p-photo-picker"><Avatar username={profile.username} image={image}/><span>Change</span><input type="file" accept="image/*" onChange={(event) => void updatePhoto(event)}/></label>
      <div><strong>{reportPosts.length}</strong><span>posts</span></div>
      <div><strong>{reflections.length}</strong><span>reflections</span></div>
    </div>
    <div className="p-profile-copy">
      <h1>{profile.displayName || "@" + profile.username}</h1><p className="p-handle">{"@" + profile.username}</p>
      {profile.campusName && <p className="p-profile-location"><Icon name="pin"/>{profile.campusName}{profile.campusAddress ? ", " + profile.campusAddress : ""}{profile.locationVisibility === "hidden" ? " · Hidden from others" : ""}</p>}
      {profile.pronouns && <p>{profile.pronouns}</p>}{profile.bio && <p>{profile.bio}</p>}{profile.linkUrl && <a href={profile.linkUrl} target="_blank" rel="noreferrer">{profile.linkUrl.replace(/^https?:\/\//, "")}</a>}
    </div>
    {profile.bannerText && <div className="p-profile-banner">{profile.bannerText}</div>}
    {identityOpen && <div className="p-identity-overlay" role="dialog" aria-modal="true" aria-label="Verified identity"><button type="button" onClick={() => setIdentityOpen(false)} aria-label="Close verified identity"/><section><header><div><p className="p-eyebrow">VERIFIED IDENTITY</p><h2>Institute record</h2></div><button type="button" onClick={() => setIdentityOpen(false)} aria-label="Close"><Icon name="close"/></button></header><div className="p-identity-details"><p><span>Student UIN</span><strong>{profile.studentUin || "Not added"}</strong></p><p><span>Department</span><strong>{profile.departmentName || "Not added"}</strong></p></div><small>This information is verified for your institute workspace.</small></section></div>}
    <div className="p-profile-actions"><button type="button" onClick={() => setEditing(true)}>Edit profile</button><button type="button" onClick={() => void share()}>Share profile</button></div>
    <ProfileContentTabs value={contentTab} onChange={setContentTab}/>
    {contentTab === "posts"
      ? reportPosts.length ? <div className="p-report-grid">{reportPosts.map((issue) => <button key={issue.id} type="button" className={"tone-" + issue.tone} onClick={() => { setSelectedReport(issue); setWorkFormOpen(false); setReportActionError(""); }}><Visual issue={issue}/><span>{issue.title}</span><b>{issue.status}</b></button>)}</div> : <EmptyReports/>
      : <ReflectionGallery reflections={reflections} issues={issues} onOpenIssue={onOpenIssue}/>}
    {selectedReport && (() => {
      const resolved = selectedReport.status === "Resolved";
      const fixed = selectedReport.status === "Fixed";
      const live = !resolved && Boolean(selectedReport.liveUntil && new Date(selectedReport.liveUntil).getTime() > Date.now());
      return <div className="p-profile-report-overlay" role="dialog" aria-modal="true" aria-label="Report actions">
        <button className="p-profile-report-backdrop" type="button" onClick={closeReportActions} aria-label="Close report actions"/>
        <section className="p-profile-report-sheet">
          <header><div><p className="p-eyebrow">YOUR REPORT</p><h2>{selectedReport.title}</h2></div><button type="button" onClick={closeReportActions} aria-label="Close"><Icon name="close"/></button></header>
          <div className="p-profile-report-state"><StatusChip status={selectedReport.status}/><span>{resolved ? "Verified and closed" : live ? "Visible in Live Issues now" : "Live window ended · repost manually"}</span></div>
          <div className="p-profile-report-actions">
            <button type="button" onClick={() => { closeReportActions(); onOpenIssue(selectedReport); }}><Icon name="comment"/><span><strong>View reflections</strong><small>Open comments, images and updates</small></span><Icon name="arrow"/></button>
            <button type="button" disabled={reportActionBusy || resolved || live} onClick={() => void runRepost()}><Icon name="share"/><span><strong>{live ? "Already live" : "Repost to Live"}</strong><small>{live ? "Available again after the 24-hour window" : "Keep this unresolved issue visible for 24 hours"}</small></span><Icon name="arrow"/></button>
            <button className={fixed || resolved ? "is-complete" : ""} type="button" disabled={resolved} onClick={() => setWorkFormOpen(!workFormOpen)}><span className="p-double-check"><Icon name="check"/><Icon name="check"/></span><span><strong>{resolved ? "Work verified" : fixed ? "Proof submitted" : "Work done"}</strong><small>{fixed ? "Waiting for independent verification" : "Add a note or before/after proof image"}</small></span><Icon name="arrow"/></button>
          </div>
          {workFormOpen && !resolved && <div className="p-profile-work-form">
            <textarea value={workNote} onChange={(event) => setWorkNote(event.target.value)} rows={3} maxLength={2000} placeholder="Explain what was fixed"/>
            {workPreview && <div className="p-profile-work-preview"><img src={workPreview} alt="Work proof preview"/><button type="button" onClick={() => { setWorkProof(null); setWorkPreview(""); }}><Icon name="close"/></button></div>}
            <label><Icon name="camera"/>{workProof ? "Change proof image" : "Add proof image"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseWorkProof}/></label>
            <button className="p-work-done-submit" type="button" disabled={reportActionBusy || (!workNote.trim() && !workProof)} onClick={() => void runWorkDone()}><span><Icon name="check"/><Icon name="check"/></span>{reportActionBusy ? "Submitting…" : "Submit work done"}</button>
          </div>}
          {reportActionError && <p className="p-profile-report-error" role="alert">{reportActionError}</p>}
        </section>
      </div>;
    })()}
  </section>;
}

function SharedProfile({ profile, image, issues, reflections, back, onOpenIssue, darkMode }: {
  profile: DbProfile; image: string; issues: Issue[]; reflections: DbIssueReflection[]; back: () => void; onOpenIssue: (issue: Issue) => void; darkMode: boolean
}) {
  const [contentTab, setContentTab] = useState<"posts" | "reflections">("posts");
  const reports = issues.filter((issue) => issue.authorId === profile.id);
  const handle = profile.username || "member";
  return <main className={"prahari p-detail-shell" + (darkMode ? " p-dark" : "")}><section className="p-screen p-profile-screen">
    <div className="p-detail-top"><button className="p-back" type="button" onClick={back}><Icon name="arrow"/></button><div><p className="p-eyebrow">INSPECTRA PROFILE</p><h1>{"@" + handle}</h1></div></div>
    <div className="p-social-profile-top"><Avatar username={handle} image={image}/><div><strong>{reports.length}</strong><span>posts</span></div><div><strong>{reflections.length}</strong><span>reflections</span></div></div>
    <div className="p-profile-copy">
      <h1>{profile.display_name || "@" + handle}</h1><p className="p-handle">{"@" + handle}</p>
      {profile.location_visibility === "public" && profile.campus_name && <p className="p-profile-location"><Icon name="pin"/>{profile.campus_name}{profile.campus_address ? ", " + profile.campus_address : ""}</p>}
      {profile.pronouns && <p>{profile.pronouns}</p>}{profile.bio && <p>{profile.bio}</p>}{profile.link_url && <a href={profile.link_url} target="_blank" rel="noreferrer">{profile.link_url.replace(/^https?:\/\//, "")}</a>}
    </div>
    {profile.banner_text && <div className="p-profile-banner">{profile.banner_text}</div>}
    <ProfileContentTabs value={contentTab} onChange={setContentTab}/>
    {contentTab === "posts"
      ? reports.length ? <div className="p-report-grid">{reports.map((issue) => <button key={issue.id} type="button" className={"tone-" + issue.tone} onClick={() => onOpenIssue(issue)}><Visual issue={issue}/><span>{issue.title}</span><b>{issue.status}</b></button>)}</div> : <EmptyReports shared/>
      : <ReflectionGallery reflections={reflections} issues={issues} onOpenIssue={onOpenIssue} shared/>}
  </section></main>;
}

function MapViewport({ coordinates }: { coordinates: [number, number] }) {
  const map = useMap();
  useEffect(() => { map.setView(coordinates, Math.max(map.getZoom(), 16), { animate: true }); }, [coordinates, map]);
  return null;
}

function CampusMapEvents({ onMove }: { onMove: (latitude: number, longitude: number) => void }) {
  useMapEvents({ click: (event) => onMove(event.latlng.lat, event.latlng.lng), moveend: (event) => { const point = event.target.getCenter(); onMove(point.lat, point.lng); } });
  return null;
}

function CampusMapPicker({ initial, onSave, onClose }: { initial?: CampusSelection | null; onSave: (selection: CampusSelection) => void; onClose: () => void }) {
  const [coordinates, setCoordinates] = useState<[number, number]>(initial ? [initial.latitude, initial.longitude] : [20.5937, 78.9629]);
  const [query, setQuery] = useState(initial?.name || ""); const [results, setResults] = useState<Array<{ display_name: string; lat: string; lon: string; place_id: number }>>([]); const [searching, setSearching] = useState(false); const [details, setDetails] = useState<{ name: string; address: string; placeId?: string }>(initial ? { name: initial.name, address: initial.address, placeId: initial.placeId } : { name: "Selected campus", address: "Move the map or tap to place the pin" });
  const describePoint = useCallback(async (latitude: number, longitude: number) => { try { const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1`); if (!response.ok) return; const data = await response.json() as { name?: string; display_name?: string; place_id?: number; address?: Record<string, string> }; const name = data.name || data.address?.college || data.address?.university || data.address?.school || data.address?.institution || "Selected campus"; const locality = data.address?.city || data.address?.town || data.address?.village || data.address?.state_district || ""; setDetails({ name, address: locality || data.display_name || "Selected campus", placeId: data.place_id ? String(data.place_id) : undefined }); } catch { /* The pin remains usable if reverse geocoding is temporarily unavailable. */ } }, []);
  const movePin = (latitude: number, longitude: number) => { setCoordinates([latitude, longitude]); void describePoint(latitude, longitude); };
  const search = async () => { const value = query.trim(); if (!value) return; setSearching(true); try { const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(value)}`); const data = response.ok ? await response.json() as Array<{ display_name: string; lat: string; lon: string; place_id: number }> : []; setResults(data); } catch { setResults([]); } finally { setSearching(false); } };
  const selectResult = (item: { display_name: string; lat: string; lon: string; place_id: number }) => { const latitude = Number(item.lat); const longitude = Number(item.lon); setDetails({ name: item.display_name.split(",")[0] || "Selected campus", address: item.display_name, placeId: String(item.place_id) }); setResults([]); movePin(latitude, longitude); };
  const useLocation = () => { if (!navigator.geolocation) return; navigator.geolocation.getCurrentPosition((position) => movePin(position.coords.latitude, position.coords.longitude), () => alert("Allow location permission, or place the pin manually."), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }); };
  return <div className="p-campus-map-overlay" role="dialog" aria-modal="true" aria-label="Choose campus location"><button className="p-campus-map-backdrop" type="button" onClick={onClose} aria-label="Close campus map"/><section className="p-campus-map-sheet"><header><div><p className="p-eyebrow">CAMPUS LOCATION</p><h2>Place your campus pin</h2></div><button type="button" onClick={onClose} aria-label="Close campus map"><Icon name="close"/></button></header><div className="p-campus-search"><input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void search(); } }} placeholder="Search college, institute or locality"/><button type="button" onClick={() => void search()} disabled={searching}>{searching ? "…" : "Search"}</button></div>{results.length > 0 && <div className="p-campus-results">{results.map((item) => <button key={item.place_id} type="button" onClick={() => selectResult(item)}>{item.display_name}</button>)}</div>}<div className="p-campus-map"><MapContainer center={coordinates} zoom={15} scrollWheelZoom className="p-campus-leaflet"><TileLayer attribution={campusTileAttribution} url={campusTileUrl}/><MapViewport coordinates={coordinates}/><CampusMapEvents onMove={movePin}/></MapContainer><span className="p-fixed-campus-pin"><Icon name="pin"/></span><button className="p-use-location" type="button" onClick={useLocation}><Icon name="pin"/>Use my location</button></div><div className="p-campus-selection"><Icon name="pin"/><div><strong>{details.name}</strong><span>{details.address}</span></div></div><button className="p-submit" type="button" onClick={() => onSave({ ...details, latitude: coordinates[0], longitude: coordinates[1] })}>Save campus <Icon name="check"/></button><small>Coordinates are saved privately for campus verification. Your profile only shows the campus name or locality.</small></section></div>;
}

function UsernameSetup({ displayName, initialUsername = "", onComplete }: { displayName: string; initialUsername?: string; onComplete: (input: { username: string; instituteName: string; departmentName: string; studentUin: string; staffAccessCode: string; campus: CampusSelection | null }) => Promise<void> }) {
  const [username, setUsername] = useState(initialUsername); const [instituteName, setInstituteName] = useState(""); const [departmentName, setDepartmentName] = useState(""); const [studentUin, setStudentUin] = useState(""); const [staffAccessCode, setStaffAccessCode] = useState(""); const [campus, setCampus] = useState<CampusSelection | null>(null); const [mapOpen, setMapOpen] = useState(false); const [saving, setSaving] = useState(false); const [message, setMessage] = useState("");
  const changeUsername = (value: string) => { const next = value.toLowerCase().replace(/[^a-z0-9_]/g, ""); setUsername(next); setMessage(localUsernameMessage(next)); };
  const submit = async () => { const localMessage = localUsernameMessage(username); if (localMessage) { setMessage(localMessage); return; } if (!instituteName.trim() || !departmentName.trim() || (!studentUin.trim() && !staffAccessCode.trim())) { setMessage("Enter institute, department and either Student UIN or staff access code."); return; } setSaving(true); try { await onComplete({ username, instituteName: instituteName.trim(), departmentName: departmentName.trim(), studentUin: studentUin.trim(), staffAccessCode: staffAccessCode.trim(), campus }); } catch (error) { setMessage(usernameErrorMessage(error)); } finally { setSaving(false); } };
  return <main className="prahari p-access-shell p-username-access"><section className="p-access-card p-username-setup"><span className="p-access-mark"><img src="/assets/inspectra-header-mark.png" alt="Inspectra"/></span><p className="p-eyebrow">WELCOME TO INSPECTRA</p><h1>Finish your profile</h1><p>Your Gmail stays private. Verify your institute identity before entering its workspace.</p><label><b>@</b><input value={username} onChange={(event) => changeUsername(event.target.value)} placeholder="Username" maxLength={30}/></label><small>This appears on your profile · 3–30 letters, numbers or underscores</small>{message && <output className="p-username-error" role="alert">{message}</output>}<label className="p-institute-name"><span>Institute / college <i>[required]</i></span><input value={instituteName} onChange={(event) => setInstituteName(event.target.value)} placeholder="Your college or organization" maxLength={140}/></label><label className="p-institute-name"><span>Department <i>[required]</i></span><input value={departmentName} onChange={(event) => setDepartmentName(event.target.value)} placeholder="Computer Science, Social Work…" maxLength={100}/></label><label className="p-institute-name"><span>Student UIN <i>[required for students]</i></span><input value={studentUin} onChange={(event) => setStudentUin(event.target.value.toUpperCase())} placeholder="Enter your Student UIN" maxLength={40}/><small>Verified securely using your institute marker.</small></label><label className="p-institute-name"><span>Staff access code <i>[staff only]</i></span><input value={staffAccessCode} onChange={(event) => setStaffAccessCode(event.target.value.toUpperCase())} placeholder="Leave blank if you are a student" maxLength={80}/><small>Validated securely by Inspectra; never stored in the app.</small></label><div className="p-campus-picker"><div><strong>Campus location <em>Optional</em></strong><span>{campus ? `${campus.name}${campus.address ? ` · ${campus.address}` : ""}` : "Add a private pin and a readable campus label."}</span></div><button type="button" onClick={() => setMapOpen(true)}><Icon name="pin"/>{campus ? "Edit campus" : "Open map"}</button></div><button className="p-submit" type="button" disabled={saving || username.length < 3 || !instituteName.trim() || !departmentName.trim() || (!studentUin.trim() && !staffAccessCode.trim())} onClick={() => void submit()}>{saving ? "Verifying…" : "Verify and continue"}<Icon name="arrow"/></button><em>Signed in as {displayName || "Google user"} · email hidden</em></section>{mapOpen && <CampusMapPicker initial={campus} onClose={() => setMapOpen(false)} onSave={(selection) => { setCampus(selection); setMapOpen(false); }}/>}</main>;
}

function IssueDetail({ issue, assignment, username, image, role, back, confirm, onRefresh, demoReflections, onDemoReflectionsChange }: { issue: Issue; assignment?: DbStaffIssueAssignment; username: string; image: string; role: string; back: () => void; confirm: () => void; onRefresh: () => Promise<void>; demoReflections: DbIssueReflection[]; onDemoReflectionsChange: (next: DbIssueReflection[]) => void }) {
  const isSample = isDemoLiveIssue(issue.id);
  const [reply, setReply] = useState("");
  const [reflectionImage, setReflectionImage] = useState<File | null>(null);
  const [reflectionPreview, setReflectionPreview] = useState("");
  const [reflections, setReflections] = useState<DbIssueReflection[]>([]);
  const [loadingReflections, setLoadingReflections] = useState(true);
  const [sendingReflection, setSendingReflection] = useState(false);
  const [reflectionError, setReflectionError] = useState("");
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const canVerify = ["inspector", "pmu", "dosje_admin"].includes(role);
  const verified = issue.status === "Resolved" || Boolean(issue.verifiedAt);

  const sampleReflections = useCallback((): DbIssueReflection[] => [
    { id: "sample-reflection-1", issue_id: issue.id, author_id: "sample-member", body: "I also noticed that this section becomes very dark after sunset.", is_official: false, comment_kind: "reflection", media_paths: [], created_at: new Date(Date.now() - 12 * 60 * 1000).toISOString(), author_avatar_url: DEMO_AVATAR, profiles: { username: "meera_updates", display_name: "Meera S.", avatar_path: null } },
    { id: "sample-reflection-2", issue_id: issue.id, author_id: "sample-staff", body: "Facilities team has received the update and will share proof after the lighting check.", is_official: true, comment_kind: "reflection", media_paths: [], created_at: new Date(Date.now() - 8 * 60 * 1000).toISOString(), author_avatar_url: DEMO_AVATAR, profiles: { username: "campus_facilities", display_name: "Campus facilities", avatar_path: null } }
  ], [issue.id]);

  const refreshReflections = useCallback(async () => {
    setReflectionError("");
    if (isSample) { setReflections([...sampleReflections(), ...demoReflections.filter((reflection) => reflection.issue_id === issue.id)]); setLoadingReflections(false); return; }
    try { setReflections(await listIssueReflections(issue.id)); }
    catch (error) { setReflectionError(error instanceof Error ? error.message : "Reflections could not be loaded."); }
    finally { setLoadingReflections(false); }
  }, [isSample, issue.id, sampleReflections, demoReflections]);

  useEffect(() => { setLoadingReflections(true); void refreshReflections(); }, [refreshReflections]);
  useEffect(() => {
    if (isSample) return;
    const channel = subscribeToIssueReflections(issue.id, () => void refreshReflections());
    return () => { void supabase.removeChannel(channel); };
  }, [isSample, issue.id, refreshReflections]);

  const reflectionProfile = (reflection: DbIssueReflection) => Array.isArray(reflection.profiles) ? reflection.profiles[0] : reflection.profiles;
  const openMemberProfile = (handle: string) => {
    const clean = handle.replace(/^@/, "").trim();
    if (!clean) return;
    window.location.assign(clean === username ? `${window.location.origin}/?tab=profile` : `${window.location.origin}/?profile=${encodeURIComponent(clean)}`);
  };
  const chooseReflectionImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    try {
      setReflectionImage(file);
      setReflectionPreview(isSample ? await compressDemoImage(file) : URL.createObjectURL(file));
    } catch (error) { setReflectionError(error instanceof Error ? error.message : "That image could not be prepared."); }
  };
  const sendReflection = async () => {
    const body = reply.trim();
    if ((!body && !reflectionImage) || sendingReflection) return;
    setSendingReflection(true); setReflectionError("");
    try {
      if (isSample) {
        const savedDemoReflection: DbIssueReflection = { id: `sample-${Date.now()}`, issue_id: issue.id, issue_title: issue.title, author_id: "me", body: body || "Shared a photo update", is_official: false, comment_kind: "reflection", media_paths: [], media_urls: reflectionPreview ? [reflectionPreview] : [], created_at: new Date().toISOString(), author_avatar_url: image || DEMO_AVATAR, profiles: { username, display_name: username, avatar_path: null } };
        const nextDemoReflections = [...demoReflections, savedDemoReflection];
        onDemoReflectionsChange(nextDemoReflections);
        setReflections([...sampleReflections(), ...nextDemoReflections.filter((reflection) => reflection.issue_id === issue.id)]);
      } else {
        const mediaPaths = reflectionImage ? [await uploadEvidence(reflectionImage, "reflections")] : [];
        await addIssueReflection(issue.id, body, mediaPaths);
        await Promise.all([refreshReflections(), onRefresh()]);
      }
      setReply(""); setReflectionImage(null); setReflectionPreview("");
    } catch (error) { setReflectionError(error instanceof Error ? error.message : "Reflection could not be posted."); }
    finally { setSendingReflection(false); }
  };
  const runVerification = async () => {
    if (isSample) { alert("Sample data cannot be verified."); return; }
    try { await verifyIssue(issue.id, "Proof checked in Inspectra. Issue verified and closed."); await Promise.all([refreshReflections(), onRefresh()]); }
    catch (error) { alert(error instanceof Error ? error.message : "Issue could not be verified."); }
  };

  const demoAssign = isSample ? demoAssignmentFor(issue.id) : undefined;
  const shownAssignment = assignment || (demoAssign ? { id: "demo-assign-" + demoAssign.issueId, issue_id: demoAssign.issueId, institute_id: "demo", staff_id: demoAssign.staffId, assigned_by: demoAssign.staffId, status: "assigned" as const, public_contact_phone: demoAssign.staffPhone, assignment_note: "Assigned to " + demoAssign.staffName, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), profiles: { username: demoAssign.staffName, display_name: demoAssign.staffName, avatar_path: null } } : undefined);
  const shownStaff = shownAssignment ? assignmentStaff(shownAssignment) : null;
  return <section className="p-detail"><header><div className="p-detail-header-actions"><button className="p-back" type="button" onClick={back}><Icon name="arrow"/></button>{shownAssignment && <button className="p-assignment-header-button" type="button" onClick={() => setAssignmentOpen(true)} aria-label="Open staff assignment"><Icon name="shield"/></button>}</div><div><p className="p-eyebrow">LIVE ISSUE</p><h1>Issue detail</h1></div><StatusChip status={issue.status}/></header><main>
    <PriorityChip priority={issue.priority}/><h2>{issue.title}</h2><p className="p-detail-copy">{issue.description}</p><Visual issue={issue}/>
    <button className="p-issue-reporter" type="button" onClick={() => openMemberProfile(issue.reporterUsername || "")}><Avatar username={issue.reporterUsername || "member"} image={issue.reporterImage}/><div><small>REPORTED BY</small><strong>{issue.reporterDisplayName || `@${issue.reporterUsername || "verified_member"}`}</strong><span>@{issue.reporterUsername || "verified_member"}</span></div><Icon name="arrow"/></button>
    {shownAssignment && <OfficialAssignmentCard assignment={shownAssignment} open={() => setAssignmentOpen(true)}/>} 
    <div className="p-detail-location"><Icon name="pin"/><div><strong>{issue.instituteName || institute}</strong><span>{issue.location}</span></div></div>
    <section className="p-accountability-simple" aria-label="Issue accountability"><button className={issue.confirmed ? "is-complete" : ""} type="button" onClick={confirm}><Icon name="check"/><strong>{issue.confirmed ? "Confirmed" : "Confirm"}</strong><span>{issue.confirms}</span></button><div><Icon name="comment"/><strong>Reflections</strong><span>{reflections.length || issue.comments}</span></div><div className={verified ? "is-complete" : issue.status === "Fixed" ? "is-pending" : ""}><Icon name="shield"/><strong>{verified ? "Verified" : issue.status === "Fixed" ? "Proof review" : "Not verified"}</strong><span>{verified ? "Closed" : "Pending"}</span></div></section>
    {canVerify && issue.status === "Fixed" && <button className="p-verify-issue" type="button" onClick={() => void runVerification()}><Icon name="check"/><Icon name="check"/> Verify proof and close</button>}
    <section className="p-reflections"><div className="p-section-title"><div><p className="p-eyebrow">USER REFLECTIONS</p><h3>Updates and evidence</h3></div><span>{reflections.length}</span></div>
      {loadingReflections && <p className="p-reflection-empty">Loading reflections…</p>}
      {!loadingReflections && !reflections.length && <p className="p-reflection-empty">No reflections yet. Add the first verified update.</p>}
      {reflections.map((reflection) => { const author = reflectionProfile(reflection); const handle = author?.username || "verified_member"; const label = reflection.comment_kind === "assignment" ? "STAFF ASSIGNED" : reflection.comment_kind === "work_done" ? "WORK DONE" : reflection.comment_kind === "verification" ? "VERIFIED" : reflection.comment_kind === "repost" ? "REPOSTED" : reflection.is_official ? "OFFICIAL" : "REFLECTION"; return <article className={`p-reflection-card kind-${reflection.comment_kind}`} key={reflection.id}><button className="p-reflection-profile" type="button" onClick={() => openMemberProfile(handle)} aria-label={`Open @${handle} profile`}><Avatar username={handle} image={reflection.author_avatar_url}/></button><div><button className="p-reflection-author" type="button" onClick={() => openMemberProfile(handle)}><strong>{author?.display_name || `@${handle}`}</strong><span>@{handle}</span></button><em>{label}</em><p>{reflection.body}</p>{Boolean(reflection.media_urls?.length) && <div className="p-reflection-media">{reflection.media_urls?.map((url) => <img src={url} alt="Reflection evidence" key={url}/>)}</div>}<small>{relativeTime(reflection.created_at)}</small></div></article>; })}
      <div className="p-reflection-composer"><Avatar username={username} image={image}/><div><textarea value={reply} onChange={(event) => setReply(event.target.value)} rows={2} maxLength={2000} placeholder="Add a reflection or verified update"/>{reflectionPreview && <div className="p-reflection-preview"><img src={reflectionPreview} alt="Reflection upload preview"/><button type="button" onClick={() => { setReflectionImage(null); setReflectionPreview(""); }}><Icon name="close"/></button></div>}<div className="p-reflection-actions"><label><Icon name="camera"/> Add image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseReflectionImage}/></label><button type="button" disabled={sendingReflection || (!reply.trim() && !reflectionImage)} onClick={() => void sendReflection()}>{sendingReflection ? "Posting…" : "Post reflection"}</button></div></div></div>
      {reflectionError && <p className="p-reflection-error" role="alert">{reflectionError}</p>}
    </section>
  </main>{assignmentOpen && shownAssignment && <div className="p-assignment-overlay" role="dialog" aria-modal="true" aria-label="Official staff assignment"><button type="button" onClick={() => setAssignmentOpen(false)} aria-label="Close assignment details"/><section><header><div><p className="p-eyebrow">OFFICIAL ASSIGNMENT</p><h2>Repair contact</h2></div><button type="button" onClick={() => setAssignmentOpen(false)}><Icon name="close"/></button></header><div className="p-assignment-profile"><Avatar username={shownStaff?.username || "staff"}/><div><strong>{shownStaff?.display_name || shownStaff?.username || "Verified staff"}</strong><span>Official staff · {assignmentStatusLabel(shownAssignment.status)}</span></div></div><p>{shownAssignment.assignment_note || "A verified repair update is in progress."}</p><a href={`tel:${shownAssignment.public_contact_phone.replace(/[^+0-9]/g, "")}`}><Icon name="phone"/>{shownAssignment.public_contact_phone}</a><small>This public work contact is shared only inside your verified institute workspace.</small></section></div>}</section>;
}


function RoleHeader({ kicker, title, back }: { kicker: string; title: string; back: () => void }) {
  return <header className="p-role-header"><button className="p-back" type="button" onClick={back} aria-label="Back to community app"><Icon name="arrow"/></button><div><p className="p-eyebrow">{kicker}</p><h1>{title}</h1></div><span><Icon name="shield"/></span></header>;
}

function FieldWorker({ back }: { back: () => void }) {
  const [taskStatus, setTaskStatus] = useState<"Assigned" | "In Progress" | "Fixed">("Assigned");
  const [proof, setProof] = useState("");
  const [vcOpen, setVcOpen] = useState(false);
  const chooseProof = (event: React.ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; if (file) setProof(URL.createObjectURL(file)); event.target.value = ""; };
  const steps = ["Assigned", "In Progress", "Fixed"];
  const active = steps.indexOf(taskStatus);
  return <section className="p-role-screen p-worker-screen"><RoleHeader kicker="FIELD WORKER APP" title="Assigned tasks" back={back}/><main>
    <div className="p-worker-summary"><div><span>Priority queue</span><strong>3 tasks</strong></div><div><span>Due today</span><strong>1 urgent</strong></div></div>
    <article className="p-worker-task"><div className="p-card-meta"><PriorityChip priority="Urgent"/><StatusChip status={taskStatus === "Fixed" ? "Fixed" : taskStatus}/></div><h2>Water leakage near the dining hall</h2><p>Residents may slip near the entrance. Secure the area and upload a proof photo after repair.</p><div className="p-task-location"><Icon name="pin"/>{institute} · Dining hall entrance</div><div className="p-worker-steps">{steps.map((step, index) => <span className={index <= active ? "done" : ""} key={step}>{index < active ? <Icon name="check"/> : index + 1}<b>{step}</b></span>)}</div>{proof && <img className="p-proof-photo" src={proof} alt="Repair proof"/>}<div className="p-worker-actions">{taskStatus === "Assigned" && <button type="button" onClick={() => setTaskStatus("In Progress")}>Start task</button>}{taskStatus === "In Progress" && <label>Upload proof<input type="file" accept="image/*" capture="environment" onChange={chooseProof}/></label>}{taskStatus === "In Progress" && proof && <button type="button" onClick={() => setTaskStatus("Fixed")}>Mark fixed</button>}{taskStatus === "Fixed" && <p><Icon name="shield"/>Awaiting inspector verification</p>}</div></article>
    <article className="p-vc-card"><div><p className="p-eyebrow">SURPRISE VC CHECK</p><h2>{vcOpen ? "VC check ready" : "Available for a PMU spot-check"}</h2><p>{vcOpen ? "Connect the in-charge and beneficiaries. The call will enter the audit trail." : "A random video-call request can arrive here during the inspection window."}</p></div><button type="button" onClick={() => setVcOpen(!vcOpen)}>{vcOpen ? "Close demo" : "Open VC demo"}</button></article>
    <article className="p-worker-assignment"><Icon name="shield"/><div><strong>Rotation assignment recorded</strong><span>Conflict check passed · Previous inspection: 31 days ago</span></div></article>
  </main></section>;
}

function PmuControl({ back, operator, issues, onOpenFieldWorker }: { back: () => void; operator: { displayName: string; username: string; memberId: string; instituteName: string; role: string }; issues: Issue[]; onOpenFieldWorker: () => void }) {
  return <ControlRoom back={back} operator={operator} onOpenFieldWorker={onOpenFieldWorker} issues={issues.map((issue) => ({ id: issue.id, title: issue.title, category: issue.category, location: issue.location, createdAt: issue.createdAt, status: issue.status, priority: issue.priority, reporterDisplayName: issue.reporterDisplayName, reporterUsername: issue.reporterUsername }))}/>;
}


function DiamondWorkspaceLoader() {
  return <div className="p-diamond-loader" aria-label="Loading" role="status">{[0, 1, 2].map((ring) => <figure key={ring} aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <i key={index} style={{ "--i": index } as CSSProperties}/>)}</figure>)}</div>;
}

function WorkspaceLoading() {
  return <main className="prahari p-workspace-loading"><DiamondWorkspaceLoader/></main>;
}

function prefersReducedMotion() {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  catch { return false; }
}
function shouldSkipLaunchIntro() {
  if (prefersReducedMotion()) return true;
  if (isAuthReturnUrl()) return true;
  try { return window.sessionStorage.getItem("inspectra-intro-done") === "1"; }
  catch { return false; }
}
function markLaunchIntroDone() {
  try { window.sessionStorage.setItem("inspectra-intro-done", "1"); } catch { /* private mode */ }
}
function LaunchIntro({ onDone }: { onDone: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finished = useRef(false);
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    markLaunchIntroDone();
    onDone();
  }, [onDone]);
  useEffect(() => {
    const video = videoRef.current;
    const timer = window.setTimeout(finish, 1800);
    const markEnded = () => finish();
    video?.addEventListener("ended", markEnded);
    video?.addEventListener("error", markEnded);
    void video?.play().catch(() => finish());
    return () => {
      window.clearTimeout(timer);
      video?.removeEventListener("ended", markEnded);
      video?.removeEventListener("error", markEnded);
    };
  }, [finish]);
  return <main className="prahari p-launch-intro" aria-label="Inspectra intro">
    <video ref={videoRef} src="/assets/inspectra-intro.mp4" autoPlay muted playsInline preload="auto" />
    <button className="p-launch-skip" type="button" onClick={finish}>Skip</button>
  </main>;
}

function AccessScreen({ profile, enterWorkspace }: { profile: { display_name: string | null; verification: string } | null; enterWorkspace: () => Promise<void> }) {
  const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false); const [attempted, setAttempted] = useState(false); const [entryError, setEntryError] = useState(""); const isConfigured = isSupabaseConfigured;
  const signIn = () => void signInWithGoogle().catch((error: Error) => alert(error.message));
  const ask = async () => { setBusy(true); setEntryError(""); try { await enterWorkspace(); setSent(true); } catch (error) { setEntryError(error instanceof Error ? error.message : "Could not prepare your workspace."); } finally { setBusy(false); } };
  useEffect(() => { if (profile && !attempted && !sent) { setAttempted(true); void ask(); } }, [profile, attempted, sent]);
  if (profile && !entryError) return <WorkspaceLoading/>;
  return <main className="prahari p-access-shell p-login-access"><section className="p-access-card"><span className="p-access-mark"><img src="/assets/inspectra-header-mark.png" alt="Inspectra"/></span><p className="p-eyebrow">SIH26095 · PRIVATE ACCOUNTABILITY</p><h1>Inspectra</h1><p>{!isConfigured ? "Supabase settings are missing from this device." : !profile ? "Sign in with Google to enter the Inspectra demo workspace." : entryError ? "Your Google sign-in worked, but workspace setup needs one retry." : sent ? "Demo workspace is ready. Opening your account setup…" : "Preparing your verified Inspectra workspace…"}</p>{!isConfigured ? <small>Add the local Supabase environment file, then restart the app.</small> : !profile ? <button className="p-submit" type="button" onClick={signIn}>Continue with Google <Icon name="arrow"/></button> : entryError ? <button className="p-submit" type="button" onClick={() => void ask()} disabled={busy}>{busy ? "Retrying…" : "Retry workspace setup"}<Icon name="arrow"/></button> : <button className="p-submit" type="button" disabled>{busy ? "Preparing account…" : "Opening account…"}<Icon name="arrow"/></button>}<div className="p-access-note"><Icon name="shield"/><span>Hackathon demo access only. Real institutes keep verified stakeholder approval.</span></div></section></main>;
}

export default function PrahariApp() {
  const params = new URLSearchParams(window.location.search); const query = params.get("tab"); const sharedUsername = params.get("profile"); const initialSurface: "community" | "staff" | "pmu" = params.get("surface") === "staff" ? "staff" : params.get("surface") === "pmu" ? "pmu" : "community"; const first: Tab = query === "report" ? "report" : query === "ai" ? "ai" : query === "profile" ? "profile" : "issues";
  const [tab, setTab] = useState<Tab>(first);
  const [surface, setSurface] = useState<"community" | "staff" | "pmu">(initialSurface);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [staffAssignments, setStaffAssignments] = useState<DbStaffIssueAssignment[]>([]);
  const [reflections, setReflections] = useState<DbIssueReflection[]>([]);
  const [demoReflections, setDemoReflections] = useState<DbIssueReflection[]>(readDemoReflections);
  const [selected, setSelected] = useState<Issue | null>(null);
  const [sampleConfirmedById, setSampleConfirmedById] = useState<Record<string, boolean>>({});
  const [image, setImage] = useState("");
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [introComplete, setIntroComplete] = useState(shouldSkipLaunchIntro);
  const [darkMode, setDarkMode] = useState(() => window.localStorage.getItem("clarus-theme") === "dark");
  const [userId, setUserId] = useState<string | null>(null);
  const [activeInstituteId, setActiveInstituteId] = useState<string | null>(null);
  const [profile, setProfile] = useState<(Pick<DbProfile, "id" | "username" | "display_name" | "avatar_path" | "bio" | "pronouns" | "link_url" | "banner_text" | "gender" | "institute_name" | "student_uin" | "department_name" | "campus_name" | "campus_address" | "campus_place_id" | "campus_latitude" | "campus_longitude" | "location_visibility" | "role"> & { verification: string }) | null>(null);
  const [sharedProfile, setSharedProfile] = useState<DbProfile | null>(null);
  const [sharedImage, setSharedImage] = useState("");
  const [sharedReflections, setSharedReflections] = useState<DbIssueReflection[]>([]);
  const username = profile?.username || "verified_member";
  const myDemoReflections = demoReflections.filter((reflection) => {
    const author = Array.isArray(reflection.profiles) ? reflection.profiles[0] : reflection.profiles;
    return author?.username === username;
  });

  const loadSecureData = useCallback(async () => {
    const nextProfile = await getProfile();
    setProfile(nextProfile);
    setImage(nextProfile?.avatar_path ? await signedEvidenceUrl(nextProfile.avatar_path) : "");

    if (nextProfile?.verification !== "verified") {
      setActiveInstituteId(null); setIssues([]); setReflections([]); setStaffAssignments([]);
      return;
    }

    const workspace = await getMyInstitute();
    setActiveInstituteId(workspace?.id ?? null);
    if (!workspace) {
      setIssues([]); setReflections([]); setStaffAssignments([]);
      return;
    }

    const [remoteIssues, memberReflections, nextAssignments] = await Promise.all([
      listIssues(workspace.id),
      listProfileReflections(nextProfile.id),
      listStaffIssueAssignments(workspace.id)
    ]);
    // The profile id is the authenticated user id, so this does not depend on
    // an asynchronous setState update during the Google-auth redirect.
    setIssues(remoteIssues.map((issue) => toUiIssue(issue, nextProfile.id)));
    setReflections(memberReflections);
    setStaffAssignments(nextAssignments);
  }, []);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const session = await currentSession();
        if (!alive) return;
        setUserId(session?.user.id ?? null);
        if (session) await loadSecureData();
        else {
          setProfile(null); setActiveInstituteId(null); setIssues([]); setReflections([]); setStaffAssignments([]);
          setSharedProfile(null); setSharedImage(""); setSharedReflections([]);
        }
      } catch (error) {
        console.error(error);
      } finally {
        if (alive) setLoading(false);
      }
    };
    void refresh();
    const { data } = supabase.auth.onAuthStateChange(() => void refresh());
    if (isAuthReturnUrl()) {
      void consumeAuthUrl(window.location.href).then((used) => {
        if (used) window.history.replaceState({}, "", window.location.pathname);
      }).catch(console.error);
    }
    const stopNativeAuth = listenNativeAuthReturn((url) => {
      markLaunchIntroDone();
      setIntroComplete(true);
      void consumeAuthUrl(url).then(async (used) => {
        if (!used) return;
        await closeAuthBrowser();
        await refresh();
      }).catch(console.error);
    });
    return () => { alive = false; data.subscription.unsubscribe(); stopNativeAuth(); };
  }, [loadSecureData]);

  useEffect(() => { window.localStorage.setItem("clarus-theme", darkMode ? "dark" : "light"); }, [darkMode]);
  useEffect(() => { window.localStorage.setItem(demoReflectionStorageKey, JSON.stringify(demoReflections)); }, [demoReflections]);
  useEffect(() => { if (!userId || !activeInstituteId || profile?.verification !== "verified") return; const channel = subscribeToInstitute(activeInstituteId, () => void loadSecureData()); return () => { void supabase.removeChannel(channel); }; }, [userId, activeInstituteId, profile?.verification, loadSecureData]);
  useEffect(() => {
    if (!sharedUsername || !profile?.username || sharedUsername === profile.username) {
      setSharedProfile(null); setSharedImage(""); setSharedReflections([]);
      return;
    }
    const demoProfile = demoMemberProfiles[sharedUsername.toLowerCase()];
    if (demoProfile) {
      setSharedProfile(demoProfile);
      setSharedImage("");
      setSharedReflections([]);
      return;
    }
    void getProfileByUsername(sharedUsername).then(async (found) => {
      if (!found) {
        setSharedProfile(null); setSharedImage(""); setSharedReflections([]);
        return;
      }
      const [avatar, memberReflections] = await Promise.all([
        found.avatar_path ? signedEvidenceUrl(found.avatar_path).catch(() => "") : Promise.resolve(""),
        listProfileReflections(found.id)
      ]);
      setSharedProfile(found);
      setSharedImage(avatar);
      setSharedReflections(memberReflections);
    }).catch((error) => console.error(error));
  }, [sharedUsername, profile?.username]);
  useEffect(() => {
    const inviteCode = new URLSearchParams(window.location.search).get("join");
    if (!inviteCode || !userId || profile?.verification !== "verified") return;
    window.history.replaceState({}, "", window.location.pathname);
    void requestCommunityJoin(inviteCode).then((status) => alert(status === "approved" ? "You joined the verified community." : "Your request was sent to the community owner for approval.")).catch((error) => alert(error instanceof Error ? error.message : "That invite link could not be used."));
  }, [userId, profile?.verification]);
  const confirm = async (id: string) => {
    if (isDemoLiveIssue(id)) {
      const next = !sampleConfirmedById[id];
      setSampleConfirmedById((current) => ({ ...current, [id]: next }));
      setSelected((current) => current?.id === id ? { ...current, confirmed: next, confirms: Math.max(0, current.confirms + (next ? 1 : -1)) } : current);
      return;
    }
    const issue = issues.find((item) => item.id === id); if (!issue) return;
    try { await toggleIssueConfirmation(id, Boolean(issue.confirmed)); await loadSecureData(); } catch (error) { alert(error instanceof Error ? error.message : "Unable to confirm this issue."); }
  };
  const latest = selected ? issues.find((item) => item.id === selected.id) || selected : null;
  const publish = async (issue: Issue, photoFile?: File) => {
    try { const mediaPaths = photoFile ? [await uploadEvidence(photoFile, "issues")] : []; await createIssue({ title: issue.title, description: issue.description, category: issue.category, priority: issue.priority.toLowerCase() as DbIssue["priority"], location: issue.location, latitude: issue.latitude, longitude: issue.longitude, instituteName: issue.instituteName || profile?.institute_name || institute, mediaPaths }); await loadSecureData(); setTab("issues"); } catch (error) { alert(error instanceof Error ? error.message : "Could not post the report."); }
  };
  const repostMyIssue = async (issueId: string) => { await repostIssue(issueId); await loadSecureData(); };
  const markWorkDone = async (issueId: string, note: string, proof?: File) => { const proofPaths = proof ? [await uploadEvidence(proof, "reflections")] : []; await submitIssueWorkDone(issueId, note, proofPaths); await loadSecureData(); };
  const saveMyProfile = async (input: ProfileFields) => { await saveProfile(input); await saveCampus({ instituteName: input.instituteName, latitude: profile?.campus_latitude ?? null, longitude: profile?.campus_longitude ?? null, campusName: input.campusName, campusAddress: input.campusAddress, campusPlaceId: profile?.campus_place_id || undefined, visibility: input.locationVisibility }); await loadSecureData(); };
  if (!introComplete) return <LaunchIntro onDone={() => setIntroComplete(true)}/>;
  if (loading) return <WorkspaceLoading/>;
  if (!userId || profile?.verification !== "verified") return <AccessScreen profile={profile} enterWorkspace={async () => { await enterDemoWorkspace(); await loadSecureData(); }}/>;
  if (!profile?.username || !profile.institute_name || !profile.department_name || (!profile.student_uin && profile.role !== "staff")) return <UsernameSetup displayName={profile?.display_name || ""} initialUsername={profile?.username || ""} onComplete={async (input) => { await saveProfile({ username: input.username, displayName: profile?.display_name || "", bio: profile?.bio || "", avatarPath: profile?.avatar_path || null }); await saveCampus({ instituteName: input.instituteName, latitude: input.campus?.latitude ?? null, longitude: input.campus?.longitude ?? null, campusName: input.campus?.name, campusAddress: input.campus?.address, campusPlaceId: input.campus?.placeId }); await completeIdentityVerification({ instituteName: input.instituteName, departmentName: input.departmentName, studentUin: input.studentUin, staffAccessCode: input.staffAccessCode }); await loadSecureData(); }}/>;
  if (sharedUsername && sharedUsername !== profile.username && sharedProfile) return <SharedProfile profile={sharedProfile} image={sharedImage} issues={issues} reflections={sharedReflections} darkMode={darkMode} back={() => { window.history.replaceState({}, "", window.location.pathname); setSharedProfile(null); setSharedReflections([]); }} onOpenIssue={(issue) => { window.history.replaceState({}, "", window.location.pathname); setSharedProfile(null); setSharedReflections([]); setSelected(issue); }}/>; 
  const canAccessOperations = ["staff", "inspector", "pmu", "dosje_admin"].includes(profile.role);
  if (surface === "staff" && canAccessOperations) return <main className={"prahari p-role-shell" + (darkMode ? " p-dark" : "")}><FieldWorker back={() => setSurface("pmu")}/></main>;
  if (surface === "pmu" && canAccessOperations) return <main className={"prahari p-role-shell" + (darkMode ? " p-dark" : "")}><PmuControl back={() => setSurface("community")} operator={{ displayName: profile.display_name || "Verified staff", username, memberId: profile.student_uin || "STAFF VERIFIED", instituteName: profile.institute_name || institute, role: profile.role }} issues={issues} onOpenFieldWorker={() => setSurface("staff")}/></main>;
  if (latest) return <main className={"prahari p-detail-shell" + (darkMode ? " p-dark" : "")}><IssueDetail issue={latest} assignment={staffAssignments.find((assignment) => assignment.issue_id === latest.id)} username={username} image={image} role={profile.role} back={() => setSelected(null)} confirm={() => void confirm(latest.id)} onRefresh={loadSecureData} demoReflections={demoReflections} onDemoReflectionsChange={setDemoReflections}/></main>;
  return <main className={"prahari" + (darkMode ? " p-dark" : "") + (updatesOpen || tab === "ai" ? " p-chat-mode" : "")}><header className="p-app-header"><div className="p-brand"><span><img src="/assets/inspectra-header-mark.png" alt=""/></span><div><strong>Inspectra</strong><small>Smart monitoring & inspection</small></div></div><div className="p-header-actions">{canAccessOperations && <button type="button" onClick={() => setSurface("pmu")} aria-label="Open staff operations dashboard"><Icon name="grid"/></button>}<button type="button" onClick={() => setPrivacyOpen(true)} aria-label="Privacy and safety information"><Icon name="info"/></button><button type="button" onClick={() => setTab("profile")} aria-label="Open profile"><Avatar username={username} image={image}/></button></div></header>{tab === "issues" && <LiveIssues issues={issues} assignments={staffAssignments} open={setSelected} confirm={confirm} report={() => setTab("report")} username={username} image={image} instituteId={activeInstituteId} instituteName={profile.institute_name || institute} sampleConfirmedById={sampleConfirmedById} demoReflections={demoReflections} onUpdateModeChange={setUpdatesOpen}/>} {tab === "report" && <ReportIssue username={username} instituteName={profile.institute_name || institute} savedCampus={profile.campus_latitude !== null && profile.campus_longitude !== null ? { name: profile.campus_name || profile.institute_name || institute, address: profile.campus_address || "Saved campus", latitude: profile.campus_latitude, longitude: profile.campus_longitude, placeId: profile.campus_place_id || undefined } : null} back={() => setTab("issues")} publish={publish}/>} {tab === "ai" && <ClarusAssistant username={username} report={() => setTab("report")} back={() => setTab("issues")}/>} {tab === "profile" && <Profile profile={{ username, displayName: profile.display_name || "", bio: profile.bio || "", avatarPath: profile.avatar_path || null, pronouns: profile.pronouns || "", linkUrl: profile.link_url || "", bannerText: profile.banner_text || "", gender: profile.gender || "", instituteName: profile.institute_name || "", studentUin: profile.student_uin || "", departmentName: profile.department_name || "", campusName: profile.campus_name || "", campusAddress: profile.campus_address || "", locationVisibility: profile.location_visibility || "public" }} image={image} issues={issues} reflections={[...reflections, ...myDemoReflections]} setImage={setImage} onSave={saveMyProfile} onOpenIssue={(issue) => { setSelected(issue); setTab("issues"); }} onRepost={repostMyIssue} onWorkDone={markWorkDone} onActivateStaff={async (code) => { await completeIdentityVerification({ instituteName: profile.institute_name || "", departmentName: profile.department_name || "", staffAccessCode: code }); await loadSecureData(); }} darkMode={darkMode} onDarkModeChange={setDarkMode}/>} {privacyOpen && <div className="p-privacy-overlay" role="dialog" aria-modal="true" aria-label="Privacy and safety"><button type="button" onClick={() => setPrivacyOpen(false)} aria-label="Close privacy information"/><section><header><div><p className="p-eyebrow">INSPECTRA PRIVACY</p><h2>Safety & privacy</h2></div><button type="button" onClick={() => setPrivacyOpen(false)}><Icon name="close"/></button></header><div><Icon name="shield"/><p>Your Gmail address is never shown. Only your username, bio and avatar are visible to approved Inspectra members. Reports, chats and evidence stay inside their institute workspace.</p></div></section></div>}<nav className="p-nav"><button className={"p-nav-live " + (tab === "issues" ? "active" : "")} type="button" onClick={() => setTab("issues")}><Icon name="issues"/><span>Live Issues</span></button><button className={"p-nav-ai " + (tab === "ai" ? "active" : "")} type="button" onClick={() => setTab("ai")}><Icon name="assistant"/><span>Inspectra AI</span></button><button className={"p-nav-profile " + (tab === "profile" ? "active" : "")} type="button" onClick={() => setTab("profile")}><Icon name="profile"/><span>Profile</span></button></nav></main>;
}
