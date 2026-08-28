export const DEMO_AVATAR = "/assets/inspectra-demo-avatar.png";

export const DEMO_STAFF = [
  { id: "staff-001", name: "Rahul Patil", phone: "9876543210" },
  { id: "staff-002", name: "Priya Kulkarni", phone: "9876543211" },
  { id: "staff-003", name: "Arjun Deshmukh", phone: "9876543212" },
  { id: "staff-004", name: "Sneha Joshi", phone: "9876543213" },
  { id: "staff-005", name: "Imran Khan", phone: "9876543214" }
];

export type DemoAssignment = { issueId: string; staffId: string; staffName: string; staffPhone: string };

export type DemoLiveIssue = {
  id: string;
  title: string;
  description: string;
  category: string;
  location: string;
  createdAt: string;
  priority: "Low" | "Medium" | "High" | "Urgent";
  reporterName: string;
  reporterUsername: string;
  reporterPhone: string;
  photo: string;
  confirms: number;
  comments: number;
};

const assignmentKey = "inspectra-demo-staff-assignments";
export const demoReflectionStorageKey = "inspectra-demo-reflections";
export const demoAssignmentEvent = "inspectra-demo-assigned";

/** Drop leftover demo assignments/reflections so Live Issues match the seed in this file. */
export function resetStoredDemoState() {
  try {
    window.localStorage.removeItem(assignmentKey);
    window.localStorage.removeItem(demoReflectionStorageKey);
  } catch { /* private mode still runs the in-memory demo */ }
}

export const demoLiveIssues: DemoLiveIssue[] = [
  { id: "demo-live-1", title: "Broken gate panel near the main entrance", description: "The damaged gate panel has sharp exposed edges and needs a safety repair before evening access.", category: "Safety & Security", location: "Main entrance gate", createdAt: "Just now", priority: "High", reporterName: "Campus facilities", reporterUsername: "facilities_demo", reporterPhone: "9000000101", photo: "/assets/inspectra-demo-gate.jpg", confirms: 3, comments: 2 },
  { id: "demo-live-2", title: "Water leakage in Hostel Block B", description: "Water is spreading near the staircase and the floor is becoming slippery.", category: "Water leakage", location: "Hostel Block B", createdAt: "12 min ago", priority: "High", reporterName: "Aman Rao", reporterUsername: "aman_rao", reporterPhone: "9000000102", photo: "/assets/inspectra-demo-water.jpg", confirms: 5, comments: 1 },
  { id: "demo-live-3", title: "CCTV camera not working near Library Gate", description: "The library gate camera is offline and night monitoring is incomplete.", category: "CCTV issue", location: "Library Gate", createdAt: "18 min ago", priority: "High", reporterName: "Meera S.", reporterUsername: "meera_updates", reporterPhone: "9000000103", photo: "/assets/inspectra-demo-cctv.jpg", confirms: 4, comments: 3 },
  { id: "demo-live-4", title: "Electrical short near Main Gate lighting", description: "Street lights near the main gate are flickering and one pole is sparking.", category: "Electrical issue", location: "Main Gate", createdAt: "27 min ago", priority: "Urgent", reporterName: "Campus watch", reporterUsername: "campus_watch", reporterPhone: "9000000104", photo: "/assets/inspectra-demo-electrical.jpg", confirms: 2, comments: 0 },
  { id: "demo-live-5", title: "Unauthorized entry reported near Hostel Block C", description: "A side gate was left open after hours and two unknown persons were seen.", category: "Security concern", location: "Hostel Block C", createdAt: "41 min ago", priority: "Urgent", reporterName: "Nisha V.", reporterUsername: "nisha_v", reporterPhone: "9000000105", photo: "/assets/inspectra-demo-security.jpg", confirms: 6, comments: 4 }
];

export function isDemoLiveIssue(id?: string) {
  return Boolean(id && (id === "sample-live-issue" || id.startsWith("demo-live-")));
}

export function readDemoAssignments(): DemoAssignment[] {
  try { return JSON.parse(window.localStorage.getItem(assignmentKey) || "[]") as DemoAssignment[]; }
  catch { return []; }
}

export function demoAssignmentFor(issueId: string) {
  return readDemoAssignments().find((item) => item.issueId === issueId);
}

export function saveDemoAssignment(assignment: DemoAssignment, notify = true) {
  const next = readDemoAssignments().filter((item) => item.issueId !== assignment.issueId);
  next.unshift(assignment);
  window.localStorage.setItem(assignmentKey, JSON.stringify(next));
  if (notify) window.dispatchEvent(new CustomEvent(demoAssignmentEvent, { detail: assignment }));
}

export function matchDemoStaff(query: string) {
  const value = query.trim().toLowerCase();
  const phone = query.replace(/\D/g, "");
  return DEMO_STAFF.find((staff) => staff.phone === phone || staff.name.toLowerCase() === value || staff.name.toLowerCase().includes(value));
}
