import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { demoAssignmentEvent, demoLiveIssues, readDemoAssignments, saveDemoAssignment } from "./demo-live";
import "./control-room.css";

type OpsStatus = "New" | "Inspection Queue" | "Assigned" | "In Progress" | "Resolved";
type OpsPriority = "Low" | "Medium" | "High" | "Urgent";
type StaffStatus = "Available" | "On Duty" | "Busy";
type CameraStatus = "Online" | "Offline" | "Needs Inspection";
type VcStatus = "Ready" | "In Use" | "Technical Issue";

type LiveIssue = {
  id: string;
  title: string;
  category: string;
  location: string;
  reportedAt: string;
  status: OpsStatus;
  reporterName: string;
  reporterPhone: string;
  priority: OpsPriority;
  assignedStaffId?: string;
  photo?: string;
};

type AssignedTask = {
  issueId: string;
  title: string;
  location: string;
  priority: OpsPriority;
  status: OpsStatus;
  reportedAt: string;
};

type StaffMember = {
  id: string;
  name: string;
  phone: string;
  role: string;
  department: string;
  status: StaffStatus;
  assignedTasks: AssignedTask[];
  cctvZone?: string;
  camerasMonitored?: number;
  camerasOnline?: number;
  camerasInspect?: number;
  vcVenue?: string;
  vcEvent?: string;
  vcStatus?: VcStatus;
  vcProblem?: string;
  micOk?: boolean;
};

type ChatLine = { id: string; text: string; time: string; own: boolean };
type RotationRow = { issueTitle: string; staffName: string; reason: string };
type SourceIssue = {
  id: string;
  title: string;
  category: string;
  location: string;
  createdAt: string;
  status: string;
  priority: string;
  reporterDisplayName?: string;
  reporterUsername?: string;
};

const mockStaffSeed: StaffMember[] = [
  { id: "staff-001", name: "Rahul Patil", phone: "9876543210", role: "Security Supervisor", department: "Campus Security", status: "Available", assignedTasks: [], cctvZone: "Block A Monitoring", camerasMonitored: 8, camerasOnline: 7, camerasInspect: 1 },
  { id: "staff-002", name: "Priya Kulkarni", phone: "9876543211", role: "Maintenance Engineer", department: "Facilities", status: "On Duty", assignedTasks: [] },
  { id: "staff-003", name: "Arjun Deshmukh", phone: "9876543212", role: "CCTV Monitoring Officer", department: "Security Operations", status: "Available", assignedTasks: [], cctvZone: "Main Gate and Library Block", camerasMonitored: 12, camerasOnline: 10, camerasInspect: 2 },
  { id: "staff-004", name: "Sneha Joshi", phone: "9876543213", role: "IT and VC Support", department: "Technical Support", status: "Available", assignedTasks: [], vcVenue: "Seminar Hall 2", vcEvent: "Department Presentation", vcStatus: "Technical Issue", vcProblem: "Microphone not detected", micOk: false },
  { id: "staff-005", name: "Imran Khan", phone: "9876543214", role: "Field Response Officer", department: "Campus Operations", status: "Busy", assignedTasks: [] }
];

function seedControlIssues(): LiveIssue[] {
  const assigned = readDemoAssignments();
  return demoLiveIssues.map((item) => {
    const found = assigned.find((entry) => entry.issueId === item.id);
    return {
      id: item.id,
      title: item.title,
      category: item.category,
      location: item.location,
      reportedAt: item.createdAt,
      status: found ? "Assigned" : "New",
      reporterName: item.reporterName,
      reporterPhone: item.reporterPhone,
      priority: item.priority,
      assignedStaffId: found?.staffId,
      photo: item.photo
    };
  });
}

function seedStaff(issues: LiveIssue[]): StaffMember[] {
  const assigned = readDemoAssignments();
  const fromSeed = mockStaffSeed.map((member) => {
    const tasks = assigned.filter((entry) => entry.staffId === member.id).flatMap((entry) => {
      const issue = issues.find((item) => item.id === entry.issueId);
      if (!issue) return [];
      return [{ issueId: issue.id, title: issue.title, location: issue.location, priority: issue.priority, status: issue.status, reportedAt: issue.reportedAt }];
    });
    return { ...member, assignedTasks: tasks, status: tasks.length && member.status === "Available" ? "On Duty" : member.status };
  });
  const extras = assigned.filter((entry) => !fromSeed.some((member) => member.id === entry.staffId));
  const extraMembers = extras.reduce<StaffMember[]>((list, entry) => {
    if (list.some((member) => member.id === entry.staffId)) return list;
    const tasks = assigned.filter((item) => item.staffId === entry.staffId).flatMap((item) => {
      const issue = issues.find((row) => row.id === item.issueId);
      if (!issue) return [];
      return [{ issueId: issue.id, title: issue.title, location: issue.location, priority: issue.priority, status: issue.status, reportedAt: issue.reportedAt }];
    });
    list.unshift({ id: entry.staffId, name: entry.staffName, phone: entry.staffPhone, role: "Official staff", department: "Campus operations", status: "On Duty", assignedTasks: tasks });
    return list;
  }, []);
  return [...extraMembers, ...fromSeed];
}

const digits = (value: string) => value.replace(/\D/g, "");

function ControlPhoto({ src }: { src: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <div className="p-cr-broken">Image unavailable</div>;
  return <img className="p-cr-photo" src={src} alt="" onError={() => setBroken(true)} />;
}

function preferredStaff(issue: LiveIssue, staff: StaffMember[]) {
  const category = issue.category.toLowerCase();
  const rank = (member: StaffMember) => {
    const available = member.status === "Available" ? 0 : member.status === "On Duty" ? 1 : 2;
    const load = member.assignedTasks.length;
    let skill = 2;
    if (category.includes("cctv") && /CCTV|Security Supervisor/i.test(member.role)) skill = 0;
    else if ((category.includes("vc") || category.includes("video")) && /IT and VC/i.test(member.role)) skill = 0;
    else if ((category.includes("water") || category.includes("electrical") || category.includes("maintenance")) && /Maintenance/i.test(member.role)) skill = 0;
    else if ((category.includes("security") || category.includes("unauthorized")) && /Security Supervisor|Field Response/i.test(member.role)) skill = 0;
    else if (member.status === "Available") skill = 1;
    return available * 100 + skill * 10 + load;
  };
  return [...staff].sort((a, b) => rank(a) - rank(b))[0];
}

function matchReason(issue: LiveIssue, member: StaffMember) {
  if (issue.category.toLowerCase().includes("cctv")) return `${member.role}, low workload, currently ${member.status.toLowerCase()}`;
  if (issue.category.toLowerCase().includes("vc")) return "IT and VC Support specialist";
  if (/water|electrical/i.test(issue.category)) return "Maintenance Engineer, nearest matching department";
  return `${member.department}, fair rotation by current workload`;
}

export default function ControlRoom({
  back,
  operator,
  onOpenFieldWorker
}: {
  back: () => void;
  operator: { displayName: string; username: string; memberId: string; instituteName: string; role: string };
  issues?: SourceIssue[];
  onOpenFieldWorker?: () => void;
}) {
  const [roomTab, setRoomTab] = useState<"live" | "duties">("live");
  const [staff, setStaff] = useState<StaffMember[]>(() => seedStaff(seedControlIssues()));
  const [opsIssues, setOpsIssues] = useState<LiveIssue[]>(seedControlIssues);
  const [chats, setChats] = useState<Record<string, ChatLine[]>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [assignQuery, setAssignQuery] = useState<Record<string, string>>({});
  const [selfQuery, setSelfQuery] = useState("");
  const [selfNote, setSelfNote] = useState("");
  const [selfPhone, setSelfPhone] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ "staff-001": true });
  const [cctvOpen, setCctvOpen] = useState<StaffMember | null>(null);
  const [vcOpen, setVcOpen] = useState<StaffMember | null>(null);
  const [rotationPhase, setRotationPhase] = useState("");
  const [rotationResults, setRotationResults] = useState<RotationRow[]>([]);
  const [rotationBanner, setRotationBanner] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const refresh = () => {
      const nextIssues = seedControlIssues();
      setOpsIssues(nextIssues);
      setStaff(seedStaff(nextIssues));
    };
    window.addEventListener(demoAssignmentEvent, refresh);
    return () => window.removeEventListener(demoAssignmentEvent, refresh);
  }, []);

  const lifecycle = [{ label: "Reported", value: 14 }, { label: "Assigned", value: 8 }, { label: "In progress", value: 5 }, { label: "Fixed", value: 3 }, { label: "Verified", value: 2 }];
  const liveIssues = opsIssues.filter((issue) => issue.status !== "Resolved");
  const selfMatches = useMemo(() => {
    const query = selfQuery.trim().toLowerCase();
    if (!query) return liveIssues.filter((issue) => !issue.assignedStaffId).slice(0, 5);
    return liveIssues.filter((issue) => [issue.title, issue.id, issue.location, issue.category].join(" ").toLowerCase().includes(query)).slice(0, 6);
  }, [liveIssues, selfQuery]);

  const flash = (message: string) => {
    setFeedback(message);
    window.setTimeout(() => setFeedback(""), 3200);
  };

  const assignIssue = (issueId: string, member: StaffMember, nextStatus: OpsStatus = "Assigned") => {
    const issue = opsIssues.find((item) => item.id === issueId);
    if (!issue) return;
    setOpsIssues((current) => current.map((item) => item.id === issueId ? { ...item, status: nextStatus, assignedStaffId: member.id } : item));
    setStaff((current) => {
      const present = current.some((item) => item.id === member.id);
      const next = present ? current : [{ ...member, assignedTasks: [] }, ...current];
      return next.map((item) => {
        if (item.id !== member.id) return { ...item, assignedTasks: item.assignedTasks.filter((task) => task.issueId !== issueId) };
        const task: AssignedTask = { issueId, title: issue.title, location: issue.location, priority: issue.priority, status: nextStatus, reportedAt: issue.reportedAt };
        const rest = item.assignedTasks.filter((entry) => entry.issueId !== issueId);
        return { ...item, assignedTasks: [task, ...rest], status: item.status === "Available" ? "On Duty" : item.status };
      });
    });
    saveDemoAssignment({ issueId, staffId: member.id, staffName: member.name, staffPhone: member.phone }, true);
  };

  const assignByQuery = (issueId: string) => {
    const query = (assignQuery[issueId] || "").trim();
    if (!query) return;
    const phone = digits(query);
    const member = staff.find((item) => digits(item.phone) === phone || item.name.toLowerCase() === query.toLowerCase() || item.name.toLowerCase().includes(query.toLowerCase()));
    if (!member) {
      flash("No staff member matched that name or phone number.");
      return;
    }
    assignIssue(issueId, member);
    setAssignQuery((current) => ({ ...current, [issueId]: "" }));
    flash(`Assigned to ${member.name}`);
  };

  const assignSelf = (issue: LiveIssue) => {
    const selfMember: StaffMember = {
      id: "staff-self",
      name: operator.displayName || `@${operator.username}`,
      phone: digits(selfPhone) || operator.memberId,
      role: "Official staff",
      department: operator.instituteName || "Campus operations",
      status: "On Duty",
      assignedTasks: []
    };
    setStaff((current) => current.some((item) => item.id === "staff-self") ? current : [selfMember, ...current]);
    assignIssue(issue.id, { ...selfMember, assignedTasks: [] }, "In Progress");
    setSelfQuery(issue.title);
    flash(`Assigned to ${selfMember.name}`);
  };

  const sendChat = (issueId: string) => {
    const text = (drafts[issueId] || "").trim();
    if (!text) return;
    const line: ChatLine = { id: `${issueId}-${Date.now()}`, text, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), own: true };
    setChats((current) => ({ ...current, [issueId]: [...(current[issueId] || []), line] }));
    setDrafts((current) => ({ ...current, [issueId]: "" }));
  };

  const runSmartRotation = () => {
    if (rotationPhase) return;
    const unassigned = liveIssues.filter((issue) => !issue.assignedStaffId);
    if (!unassigned.length) {
      setRotationBanner("Smart rotation complete: no unassigned live issues.");
      return;
    }
    setRotationResults([]);
    setRotationBanner("");
    setRotationPhase("Analyzing staff availability…");
    window.setTimeout(() => setRotationPhase("Matching skills and workload…"), 700);
    window.setTimeout(() => {
      let workingStaff = staff.map((member) => ({ ...member, assignedTasks: [...member.assignedTasks] }));
      const rows: RotationRow[] = [];
      unassigned.forEach((issue) => {
        const pick = preferredStaff(issue, workingStaff);
        if (!pick) return;
        workingStaff = workingStaff.map((member) => member.id === pick.id
          ? { ...member, assignedTasks: [{ issueId: issue.id, title: issue.title, location: issue.location, priority: issue.priority, status: "Assigned", reportedAt: issue.reportedAt }, ...member.assignedTasks], status: member.status === "Available" ? "On Duty" : member.status }
          : member);
        rows.push({ issueTitle: issue.title, staffName: pick.name, reason: matchReason(issue, pick) });
        assignIssue(issue.id, pick);
      });
      setRotationResults(rows);
      setRotationPhase("");
      setRotationBanner(`Smart rotation complete: ${rows.length} live issues assigned across ${new Set(rows.map((row) => row.staffName)).size} staff members.`);
      setRoomTab("duties");
    }, 1500);
  };

  return (
    <section className="p-role-screen p-pmu-screen p-control-room">
      <header className="p-role-header">
        <button className="p-back" type="button" onClick={back} aria-label="Back to community app"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
        <div><p className="p-eyebrow">STAFF OPERATIONS</p><h1>Control Room</h1></div>
        {onOpenFieldWorker ? <button className="p-cr-field-open" type="button" onClick={onOpenFieldWorker}>Field demo</button> : <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 19 6v5.2c0 4.3-2.7 7.6-7 9.3-4.3-1.7-7-5-7-9.3V6l7-2.5Z" fill="none" stroke="currentColor" strokeWidth="1.9"/></svg></span>}
      </header>
      <div className="p-cr-tabs" role="tablist" aria-label="Control Room sections">
        <button className={roomTab === "live" ? "active" : ""} type="button" role="tab" aria-selected={roomTab === "live"} onClick={() => setRoomTab("live")}>Live Issues</button>
        <button className={roomTab === "duties" ? "active" : ""} type="button" role="tab" aria-selected={roomTab === "duties"} onClick={() => setRoomTab("duties")}>Staff Duties</button>
      </div>
      {feedback && <p className="p-cr-toast" role="status">{feedback}</p>}
      <main>
        {roomTab === "live" && <>
          <div className="p-pmu-filter"><span>{operator.instituteName || "Institute"}</span><strong>Staff workspace</strong></div>
          <div className="p-pmu-metrics"><div><span>Open issues</span><strong>{liveIssues.length}</strong></div><div><span>Urgent</span><strong>{liveIssues.filter((issue) => issue.priority === "Urgent").length}</strong></div><div><span>Assigned</span><strong>{liveIssues.filter((issue) => issue.assignedStaffId).length}</strong></div></div>
          <article className="p-pmu-lifecycle"><div><p className="p-eyebrow">REPORT LIFECYCLE</p><h2>Inspection queue</h2></div><div className="p-lifecycle-bars">{lifecycle.map((item) => <div key={item.label}><span style={{ "--level": `${Math.max(18, item.value * 7)}%` } as CSSProperties}/><b>{item.value}</b><small>{item.label}</small></div>)}</div></article>

          {liveIssues.map((issue) => {
            const assignee = staff.find((member) => member.id === issue.assignedStaffId);
            return <article className="p-cr-issue" key={issue.id}>
              <div className="p-cr-issue-top">
                <span className={"p-cr-badge cat"}>{issue.category}</span>
                <span className={"p-cr-badge st st-" + issue.status.toLowerCase().replace(/\s/g, "-")}>{issue.status}</span>
              </div>
              <h2>{issue.title}</h2>
              {issue.photo && <ControlPhoto src={issue.photo} />}
              <p className="p-cr-meta"><b>{issue.location}</b> · {issue.reportedAt} · {issue.priority}</p>
              <div className="p-cr-reporter">
                <strong>{issue.reporterName}</strong>
                <span>{issue.reporterPhone}</span>
              </div>
              {assignee && <p className="p-cr-assigned">Assigned to {assignee.name} · {assignee.phone}</p>}
              <div className="p-cr-thread" aria-live="polite">
                {(chats[issue.id] || []).map((line) => <p key={line.id}><b>{line.own ? "You" : issue.reporterName}</b> {line.text}<time>{line.time}</time></p>)}
              </div>
              <div className="p-cr-chat">
                <input value={drafts[issue.id] || ""} onChange={(event) => setDrafts((current) => ({ ...current, [issue.id]: event.target.value }))} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); sendChat(issue.id); } }} placeholder="Type a message to the reporter..." />
                <button type="button" onClick={() => sendChat(issue.id)} aria-label="Send message">Send</button>
              </div>
              <div className="p-cr-assign">
                <label>Assign task<input value={assignQuery[issue.id] || ""} onChange={(event) => setAssignQuery((current) => ({ ...current, [issue.id]: event.target.value }))} placeholder="Enter staff phone number or name" /></label>
                <button type="button" onClick={() => assignByQuery(issue.id)}>Assign</button>
              </div>
            </article>;
          })}

          <section className="p-staff-assignment-form">
            <div>
              <p className="p-eyebrow">OFFICIAL ISSUE UPDATE</p>
              <h2>Assign Yourself to a Live Issue</h2>
              <p>Your status, public work contact and note will appear under the issue for verified institute members.</p>
            </div>
            <label>Live issue
              <input value={selfQuery} onChange={(event) => setSelfQuery(event.target.value)} placeholder="Search or type an issue to assign yourself..." />
            </label>
            {selfMatches.length > 0 && <div className="p-cr-suggest">{selfMatches.map((issue) => <button type="button" key={issue.id} onClick={() => assignSelf(issue)}>{issue.title}<small>{issue.location} · {issue.id}</small></button>)}</div>}
            <label>Public work mobile<input value={selfPhone} onChange={(event) => setSelfPhone(event.target.value)} inputMode="tel" placeholder="e.g. +91 98765 43210" maxLength={24}/></label>
            <label>Update note<textarea value={selfNote} onChange={(event) => setSelfNote(event.target.value)} maxLength={500} placeholder="What will be done and when?" rows={3}/></label>
          </section>
        </>}

        {roomTab === "duties" && <>
          <button className="p-cr-rotate" type="button" onClick={runSmartRotation} disabled={Boolean(rotationPhase)}>
            {rotationPhase || "Run Smart Rotation"}
          </button>
          {rotationBanner && <p className="p-cr-rotate-banner" role="status">{rotationBanner}</p>}
          {rotationResults.length > 0 && <section className="p-cr-results"><h2>Smart Rotation Results</h2>{rotationResults.map((row) => <article key={row.issueTitle}><strong>{row.issueTitle}</strong><span>→ Assigned to {row.staffName}</span><small>Reason: {row.reason}</small></article>)}</section>}

          {staff.map((member) => {
            const open = Boolean(expanded[member.id]);
            return <article className="p-cr-staff" key={member.id}>
              <button className="p-cr-staff-head" type="button" onClick={() => setExpanded((current) => ({ ...current, [member.id]: !open }))} aria-expanded={open}>
                <div>
                  <strong>{member.name}</strong>
                  <span>{member.phone}</span>
                  <small>{member.role} · {member.department}</small>
                </div>
                <em className={"st-" + member.status.toLowerCase().replace(/\s/g, "-")}>{member.status}</em>
              </button>
              <p className="p-cr-staff-stats">Assigned Issues: {member.assignedTasks.length} · CCTV Duty: {member.cctvZone || "Not Assigned"} · VC Duty: {member.vcVenue ? member.vcStatus || "Assigned" : "Not Assigned"}</p>
              {open && <div className="p-cr-staff-body">
                <div>
                  <h3>Assigned Tasks</h3>
                  {member.assignedTasks.length ? member.assignedTasks.map((task, index) => <article key={task.issueId} className="p-cr-task">
                    <b>{index + 1}. {task.title}</b>
                    <span>Location: {task.location}</span>
                    <span>Priority: {task.priority}</span>
                    <span>Status: {task.status}</span>
                    <span>Reported: {task.reportedAt}</span>
                  </article>) : <p>No assigned live issues yet.</p>}
                </div>
                {member.cctvZone && <div className="p-cr-duty">
                  <h3>CCTV Duty</h3>
                  <p>Zone: {member.cctvZone}</p>
                  <p>Cameras Monitored: {member.camerasMonitored}</p>
                  <p>Online: {member.camerasOnline} · Needs Inspection: {member.camerasInspect}</p>
                  <button type="button" onClick={() => setCctvOpen(member)}>Open CCTV Feed</button>
                </div>}
                {member.vcVenue && <div className="p-cr-duty">
                  <h3>VC Duty</h3>
                  <p>Venue: {member.vcVenue}</p>
                  <p>Event: {member.vcEvent}</p>
                  <p>Status: {member.vcStatus}{member.vcProblem ? ` · Problem: ${member.vcProblem}` : ""}</p>
                  <button type="button" onClick={() => setVcOpen(member)}>Open VC Support Panel</button>
                </div>}
              </div>}
            </article>;
          })}
        </>}
      </main>

      {cctvOpen && <div className="p-cr-modal" role="dialog" aria-modal="true" aria-label="CCTV feed">
        <button type="button" className="p-cr-backdrop" onClick={() => setCctvOpen(null)} aria-label="Close CCTV feed"/>
        <section>
          <header><h2>{cctvOpen.cctvZone}</h2><button type="button" onClick={() => setCctvOpen(null)}>Close</button></header>
          <p className="p-cr-live">LIVE · {new Date().toLocaleTimeString()}</p>
          <div className="p-cr-cams">{["CAM-01 Library Gate", "CAM-04 Main Gate", "CAM-09 Hostel Road", "CAM-12 Quad"].map((name, index) => {
            const status: CameraStatus = index === 2 ? "Needs Inspection" : index === 3 ? "Offline" : "Online";
            return <article key={name}><div className={"p-cr-feed " + status.toLowerCase().replace(/\s/g, "-")}/><b>{name}</b><span>{status}</span></article>;
          })}</div>
          <button type="button" onClick={() => { flash("Camera issue reported to inspection queue."); setCctvOpen(null); }}>Report Camera Issue</button>
        </section>
      </div>}

      {vcOpen && <div className="p-cr-modal" role="dialog" aria-modal="true" aria-label="VC support panel">
        <button type="button" className="p-cr-backdrop" onClick={() => setVcOpen(null)} aria-label="Close VC panel"/>
        <section>
          <header><h2>{vcOpen.vcVenue}</h2><button type="button" onClick={() => setVcOpen(null)}>Close</button></header>
          <p>{vcOpen.vcEvent} · {vcOpen.vcStatus}</p>
          <div className="p-cr-equip"><span>Camera: Ready</span><span>Microphone: {vcOpen.micOk ? "Fixed" : "Not detected"}</span><span>Display: Ready</span><span>Internet: Ready</span></div>
          <div className="p-cr-vc-actions">
            <button type="button" onClick={() => { setStaff((current) => current.map((item) => item.id === vcOpen.id ? { ...item, micOk: true, vcStatus: "Ready", vcProblem: undefined } : item)); setVcOpen((current) => current ? { ...current, micOk: true, vcStatus: "Ready", vcProblem: undefined } : current); flash("Microphone marked as fixed."); }}>Mark microphone as fixed</button>
            <button type="button" onClick={() => flash("VC connection restarted.")}>Restart VC connection</button>
            <button type="button" onClick={() => { setStaff((current) => current.map((item) => item.id === vcOpen.id ? { ...item, vcStatus: "Technical Issue", vcProblem: "Projector / display issue" } : item)); setVcOpen((current) => current ? { ...current, vcStatus: "Technical Issue", vcProblem: "Projector / display issue" } : current); flash("Display issue reported."); }}>Report a projector/display issue</button>
          </div>
        </section>
      </div>}
    </section>
  );
}
