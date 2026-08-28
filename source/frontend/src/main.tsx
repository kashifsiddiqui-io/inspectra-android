import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import PrahariApp from "./prahari";
import { prepareNativeShell } from "./capacitor-native";

type Tab = "Chats" | "Community" | "AI" | "Camera";
type ActiveView = Tab | "Trending" | "Profile";
type CommunityStep = "list" | "intro" | "setup" | "details" | "join" | "chat" | "info";

const communityGroups = [
  { initials: "CC", name: "Campus Connect", detail: "Announcements", preview: "Maintenance update: Block C lighting is under review.", date: "Today", tone: "green" },
  { initials: "CS", name: "CSE Student Circle", detail: "3 new posts", preview: "Share class updates, photos and student support.", date: "Yesterday", tone: "blue" },
  { initials: "EC", name: "Events & Clubs", detail: "Upcoming event", preview: "Open mic registrations are now available.", date: "Mon", tone: "peach" },
];

const requestedTab = new URLSearchParams(window.location.search).get("tab");
const requestedScreen = new URLSearchParams(window.location.search).get("screen");
const requestedGroup = new URLSearchParams(window.location.search).get("group");
const requestedJoin = new URLSearchParams(window.location.search).get("join");
const previewHash = window.location.hash.slice(1);
const initialTab: ActiveView = requestedJoin ? "Community" : requestedTab === "community" ? "Community" : requestedTab === "trending" ? "Trending" : requestedTab === "profile" ? "Profile" : "Chats";
const initialCommunityStep: CommunityStep = requestedJoin ? "join" : requestedScreen === "details" ? "details" : previewHash === "events-info" || requestedScreen === "info" ? "info" : requestedScreen === "chat" || previewHash === "events-clubs" ? "chat" : "list";

function ArrowIcon({ direction = "left" }: { direction?: "left" | "right" }) {
  return direction === "left" ? (
    <svg className="arrow-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
  ) : (
    <svg className="arrow-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
  );
}

function CameraIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7.5h3l1.2-2h6.6l1.2 2h3A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5Z" /><circle cx="12" cy="13" r="3.2" /></svg>;
}

function BackButton({ onClick, label = "Back" }: { onClick: () => void; label?: string }) {
  return <button className="flow-back" type="button" aria-label={label} onClick={onClick}><ArrowIcon /></button>;
}

function UserAvatar({ username, image, className = "" }: { username: string; image: string; className?: string }) {
  return <span className={`user-avatar ${className}`}>{image ? <img src={image} alt={`${username} profile`} /> : <span>{username.slice(0, 1).toUpperCase()}</span>}</span>;
}

function KeyIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="12" r="3.5" /><path d="M11.5 12h8m-3 0v3m-3-3v2" /></svg>; }
function PaintIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c-4.8 0-8.5 3.1-8.5 7.2 0 3.8 3.1 6.8 7 6.8h1.1c.8 0 1.3.8.9 1.5-.5 1 .2 1.8 1.3 1.8 4 0 7.2-3.5 7.2-8.1 0-5.2-4-9.2-9-9.2Z" /><circle cx="7.4" cy="10" r=".8" /><circle cx="10.5" cy="7.7" r=".8" /><circle cx="14.1" cy="7.7" r=".8" /></svg>; }

function ProfileScreen({ username, image, onBack, onUsernameChange, onImageChange, onLogout }: { username: string; image: string; onBack: () => void; onUsernameChange: (username: string) => void; onImageChange: (file: File | undefined) => void; onLogout: () => void }) {
  const [draftUsername, setDraftUsername] = useState(username);
  const [page, setPage] = useState<"settings" | "account" | "username" | "appearance">("settings");
  const [darkMode, setDarkMode] = useState(false);
  const [systemDefault, setSystemDefault] = useState(true);
  const [showPhotoMenu, setShowPhotoMenu] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [pendingPhotoUrl, setPendingPhotoUrl] = useState("");
  const choosePhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPendingPhoto(file);
    setPendingPhotoUrl(URL.createObjectURL(file));
    setShowPhotoMenu(false);
    event.target.value = "";
  };
  const removePhoto = () => { onImageChange(undefined); setShowPhotoMenu(false); };
  const back = () => page === "settings" ? onBack() : setPage("settings");
  return <section className="profile-screen" aria-label="Profile and settings">
    <div className="flow-topbar"><BackButton onClick={back} /><h2>{page === "username" ? "Username" : page === "account" ? "Account" : page === "appearance" ? "Appearance" : "Profile"}</h2></div>
    {page === "settings" && <><p className="settings-label only-settings">Settings</p><div className="profile-settings"><button type="button" onClick={() => setPage("account")}><KeyIcon /><span>Account</span><b>›</b></button><button type="button" onClick={() => setPage("appearance")}><PaintIcon /><span>Appearance</span><b>›</b></button></div></>}
    {page === "account" && <div className="settings-detail" aria-label="Account options"><button type="button">Security notifications <b>›</b></button><button type="button" onClick={() => setPage("username")}>Username <b>›</b></button><button className="log-out" type="button" onClick={onLogout}>Log out</button></div>}
    {page === "username" && <div className="profile-card"><button className="profile-photo-picker" type="button" onClick={() => setShowPhotoMenu(true)}><UserAvatar username={draftUsername || "U"} image={image} /><b>{image ? "✎" : "＋"}</b></button><button className="change-photo-link" type="button" onClick={() => setShowPhotoMenu(true)}>{image ? "Change profile photo" : "Add profile photo"}</button><label className="profile-username"><span>Username</span><input value={draftUsername} maxLength={24} onChange={(event) => setDraftUsername(event.target.value.replace(/\s/g, ""))} placeholder="Choose a username" /><small>Visible to everyone in Inspectra</small></label><button className="save-profile-button" type="button" disabled={!draftUsername.trim()} onClick={() => { onUsernameChange(draftUsername.trim()); setPage("account"); }}>Save profile</button></div>}
    {page === "appearance" && <div className="settings-detail appearance-detail" aria-label="Appearance options"><button type="button" onClick={() => { setDarkMode(!darkMode); if (!darkMode) setSystemDefault(false); }}><span>Dark mode</span><i className={darkMode ? "toggle enabled" : "toggle"}><em /></i></button><button type="button" onClick={() => { setSystemDefault(!systemDefault); if (!systemDefault) setDarkMode(false); }}><span>Use system default</span><i className={systemDefault ? "toggle enabled" : "toggle"}><em /></i></button></div>}
    {showPhotoMenu && <div className="photo-action-overlay" role="dialog" aria-label="Profile photo actions"><button className="photo-overlay-dismiss" type="button" aria-label="Close photo menu" onClick={() => setShowPhotoMenu(false)} /><div className="photo-action-sheet"><h3>Profile photo</h3><label><span>▧</span>Add an image<input type="file" accept="image/*" onChange={choosePhoto} /></label><label><span>◉</span>Take an image<input type="file" accept="image/*" capture="environment" onChange={choosePhoto} /></label>{image && <button className="remove-photo-action" type="button" onClick={removePhoto}><span>×</span>Remove current profile image</button>}<button className="photo-cancel" type="button" onClick={() => setShowPhotoMenu(false)}>Cancel</button></div></div>}
    {pendingPhoto && <div className="photo-crop-overlay" role="dialog" aria-label="Crop profile photo"><div className="photo-crop-sheet"><div className="flow-topbar"><button className="flow-back" type="button" aria-label="Cancel crop" onClick={() => { setPendingPhoto(null); setPendingPhotoUrl(""); }}><ArrowIcon /></button><h2>Crop photo</h2></div><p>Position your image inside the fixed square.</p><div className="square-crop-box"><img src={pendingPhotoUrl} alt="Preview of selected profile photo" /></div><button className="save-profile-button" type="button" onClick={() => { onImageChange(pendingPhoto); setPendingPhoto(null); setPendingPhotoUrl(""); }}>Set profile photo</button></div></div>}
  </section>;
}

function NewCommunityIntro({ onClose, onStart }: { onClose: () => void; onStart: () => void }) {
  return (
    <section className="community-flow intro-flow" aria-label="Create a new community">
      <button className="flow-close" type="button" aria-label="Close" onClick={onClose}>×</button>
      <div className="create-illustration">
        <img src="/assets/community-create-illustration.png" alt="People sharing announcements and community updates" />
      </div>
      <div className="intro-copy">
        <h2>Create a new community</h2>
        <p>Bring together a college, department, club, or hostel. Create topic-based groups and share important announcements.</p>
        <button className="example-link" type="button">See example communities <span>›</span></button>
      </div>
      <button className="primary-flow-button" type="button" onClick={onStart}>Get started</button>
    </section>
  );
}

function NewCommunitySetup({ onBack, onComplete }: { onBack: () => void; onComplete: (name: string) => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("Hi everyone! This community is for members to chat in topic-based groups and get important announcements.");

  return (
    <form className="community-flow setup-flow" onSubmit={(event) => { event.preventDefault(); if (name.trim()) onComplete(name.trim()); }}>
      <div className="flow-topbar">
        <BackButton onClick={onBack} />
        <h2>New community</h2>
      </div>
      <button className="example-link centered" type="button">See examples <span>›</span></button>
      <div className="photo-picker" role="img" aria-label="Community photo placeholder">
        <img src="/assets/people-community-svgrepo-com.svg" alt="" />
        <b>↻</b>
        <small>Change photo</small>
      </div>
      <label className="field-label">
        <span>Community name</span>
        <input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} autoFocus placeholder="e.g. CSE 2026" />
        <small>{name.length}/100</small>
      </label>
      <label className="field-label description-field">
        <span>Community description</span>
        <textarea value={description} maxLength={180} onChange={(event) => setDescription(event.target.value)} rows={4} />
        <small>{description.length}/180</small>
      </label>
      <button className="continue-button" type="submit" disabled={!name.trim()} aria-label="Create community"><ArrowIcon direction="right" /></button>
    </form>
  );
}

function CommunityDetails({ name, onBack, onShare, onOpenChat }: { name: string; onBack: () => void; onShare: () => void; onOpenChat: () => void }) {
  return (
    <section className="community-flow details-flow" aria-label={`${name} community details`}>
      <div className="flow-topbar details-topbar">
        <BackButton onClick={onBack} />
        <button className="more-button" type="button" aria-label="More options">•••</button>
      </div>
      <div className="community-profile">
        <span className="profile-avatar"><img src="/assets/people-community-svgrepo-com.svg" alt="" /></span>
        <div><h2>{name}</h2><p>Community · 2 groups</p></div>
      </div>
      <button className="detail-row" type="button">
        <span className="announcement-mark">⌁</span>
        <span><strong>Announcements</strong><small>Welcome to your community!</small></span>
        <time>Now</time>
      </button>
      <p className="groups-heading">Groups you are in</p>
      <button className="detail-row" type="button">
        <span className="general-mark">•••</span>
        <span><strong>General</strong><small>Invite members to start chatting</small></span>
        <time>Now</time>
      </button>
      <p className="empty-group-copy">Groups added to the community will appear here. Community members can join these groups.</p>
      <div className="community-actions"><button className="share-community-button" type="button" onClick={onShare}>Share WhatsApp invite</button><button className="primary-flow-button" type="button" onClick={onOpenChat}><b>→</b> Open community chat</button></div>
    </section>
  );
}

function CommunityJoin({ name, onJoin }: { name: string; onJoin: () => void }) {
  return <section className="community-flow join-community-flow" aria-label={`Join ${name}`}><div className="create-illustration"><img src="/assets/community-create-illustration.png" alt="Community invitation" /></div><div className="intro-copy"><p className="section-kicker">COMMUNITY INVITATION</p><h2>Join {name}</h2><p>You were invited to this Inspectra community. Join to receive updates, share photos, and take part in the discussion.</p></div><button className="primary-flow-button" type="button" onClick={onJoin}>Join community</button></section>;
}

function GroupChat({ name, profileImage, userImage, username, onBack, onInfo }: { name: string; profileImage: string; userImage: string; username: string; onBack: () => void; onInfo: () => void }) {
  return <section className="group-chat-screen" aria-label={`${name} group chat`}>
    <header className="group-chat-header">
      <BackButton onClick={onBack} />
      <button className="chat-group-profile" type="button" onClick={onInfo} aria-label="Open group information">
        {profileImage ? <img src={profileImage} alt="" /> : <span>{name.slice(0, 2).toUpperCase()}</span>}
      </button>
      <button className="chat-group-name" type="button" onClick={onInfo}><strong>{name}</strong><small>Tap for group info</small></button>
      <button className="chat-header-more" type="button" onClick={onInfo} aria-label="Group information">•••</button>
    </header>
    <div className="chat-message-area">
      <p className="chat-day">TODAY</p>
      <article className="chat-bubble incoming"><strong>Inspectra Admin</strong><p>Welcome to {name}! Share updates, images, and useful links here.</p><time>9:45 PM</time></article>
      <div className="own-message"><UserAvatar username={username} image={userImage} className="message-avatar" /><article className="chat-bubble outgoing"><strong>@{username}</strong><p>Great, I will share the event details here.</p><time>9:46 PM ✓✓</time></article></div>
      <article className="chat-bubble incoming"><strong>Campus Team</strong><p>Use the header to see shared links, images, files, and manage the group photo.</p><time>9:47 PM</time></article>
    </div>
    <div className="chat-composer"><button type="button" aria-label="Attach media">＋</button><input placeholder="Message" aria-label="Write a message" /><button className="chat-send" type="button" aria-label="Send message">➤</button></div>
  </section>;
}

function GroupInfo({ name, profileImage, onBack, onProfileChange }: { name: string; profileImage: string; onBack: () => void; onProfileChange: (file: File | undefined) => void }) {
  const [mediaTab, setMediaTab] = useState<"Links" | "Images" | "Files">("Links");
  const [showPhotoMenu, setShowPhotoMenu] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [pendingPhotoUrl, setPendingPhotoUrl] = useState("");
  const content = mediaTab === "Links" ? "No shared links yet. Links sent in the group will appear here." : mediaTab === "Images" ? "No shared images yet. Group photos will appear here." : "No files shared yet. PDFs and documents will appear here.";
  const choosePhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPendingPhoto(file);
    setPendingPhotoUrl(URL.createObjectURL(file));
    setShowPhotoMenu(false);
    event.target.value = "";
  };

  return <section className="group-info-screen" aria-label={`${name} group information`}>
    <div className="flow-topbar"><BackButton onClick={onBack} /><h2>Community info</h2></div>
    <div className="group-info-profile">
      <button className="group-photo-upload" type="button" onClick={() => setShowPhotoMenu(true)}>
        {profileImage ? <img src={profileImage} alt="" /> : <span>{name.slice(0, 2).toUpperCase()}</span>}
        <b>{profileImage ? "✎" : "＋"}</b>
      </button>
      <h2>{name}</h2><p>Community group · 3 members</p>
      <button className="add-photo-link" type="button" onClick={() => setShowPhotoMenu(true)}>{profileImage ? "Change profile image" : "Add profile image"}</button>
    </div>
    <div className="media-tabs" role="tablist">
      {(["Links", "Images", "Files"] as const).map((tab) => <button className={mediaTab === tab ? "selected" : ""} type="button" role="tab" key={tab} onClick={() => setMediaTab(tab)}>{tab}</button>)}
    </div>
    <div className="media-panel"><span>{mediaTab === "Links" ? "↗" : mediaTab === "Images" ? "▧" : "▤"}</span><p>{content}</p></div>
    <button className="group-invite-button" type="button">Share group invite link</button>
    {showPhotoMenu && <div className="photo-action-overlay" role="dialog" aria-label="Community photo actions"><button className="photo-overlay-dismiss" type="button" aria-label="Close photo menu" onClick={() => setShowPhotoMenu(false)} /><div className="photo-action-sheet"><h3>Community image</h3><label><span>▧</span>Add an image<input type="file" accept="image/*" onChange={choosePhoto} /></label><label><span>◉</span>Take an image<input type="file" accept="image/*" capture="environment" onChange={choosePhoto} /></label>{profileImage && <button className="remove-photo-action" type="button" onClick={() => { onProfileChange(undefined); setShowPhotoMenu(false); }}><span>×</span>Remove current community image</button>}<button className="photo-cancel" type="button" onClick={() => setShowPhotoMenu(false)}>Cancel</button></div></div>}
    {pendingPhoto && <div className="photo-crop-overlay" role="dialog" aria-label="Crop community image"><div className="photo-crop-sheet"><div className="flow-topbar"><button className="flow-back" type="button" aria-label="Cancel crop" onClick={() => { setPendingPhoto(null); setPendingPhotoUrl(""); }}><ArrowIcon /></button><h2>Crop image</h2></div><p>Position your image inside the fixed square.</p><div className="square-crop-box"><img src={pendingPhotoUrl} alt="Preview of selected community image" /></div><button className="save-profile-button" type="button" onClick={() => { onProfileChange(pendingPhoto); setPendingPhoto(null); setPendingPhotoUrl(""); }}>Set community image</button></div></div>}
  </section>;
}

function TrendingScreen({ onClose, username, userImage }: { onClose: () => void; username: string; userImage: string }) {
  type FeedPost = { id: number; name: string; handle: string; text: string; tags: string[]; likes: number; replies: number; shares: number; image?: string; avatar?: string; liked?: boolean; featured?: boolean };
  const [activeFeedTab, setActiveFeedTab] = useState<"create" | "feed">("feed");
  const [text, setText] = useState("");
  const [imageName, setImageName] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [replyingTo, setReplyingTo] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  const [sharedPost, setSharedPost] = useState<number | null>(null);
  const [posts, setPosts] = useState<FeedPost[]>([
    { id: 1, name: "Campus Facilities", handle: "campus_facilities", text: "Water has been restored near Block C. Thank you to everyone who reported it and shared updates.", tags: ["#CampusUpdate", "#Resolved"], likes: 86, replies: 14, shares: 22, featured: true },
    { id: 2, name: "Ayesha Sharmeen", handle: "ayesha_sharmeen", text: "The ramp outside the central library needs attention. It is difficult to use during rain. Please add a non-slip surface.", tags: ["#Accessibility", "#CampusCare"], likes: 43, replies: 8, shares: 10 },
  ]);
  const readyToPost = Boolean(text.trim() || imageUrl);
  const chooseImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImageName(file.name);
    setImageUrl(URL.createObjectURL(file));
    event.target.value = "";
  };
  const publish = () => {
    if (!readyToPost) return;
    const tags = [...new Set((text.match(/#[\w-]+/g) || ["#CampusPulse"]))];
    setPosts((current) => [{ id: Date.now(), name: username, handle: username, text: text.trim() || "Photo update", tags, likes: 0, replies: 0, shares: 0, image: imageUrl, avatar: userImage }, ...current]);
    setText(""); setImageName(""); setImageUrl(""); setActiveFeedTab("feed");
  };
  const toggleLike = (id: number) => setPosts((current) => current.map((post) => post.id === id ? { ...post, liked: !post.liked, likes: post.likes + (post.liked ? -1 : 1) } : post));
  const sendReply = (id: number) => { if (!replyText.trim()) return; setPosts((current) => current.map((post) => post.id === id ? { ...post, replies: post.replies + 1 } : post)); setReplyText(""); setReplyingTo(null); };
  const sharePost = async (post: FeedPost) => { const shareText = `${post.text}\n${post.tags.join(" ")}`; try { if (navigator.share) await navigator.share({ title: "Inspectra Live Feed", text: shareText }); else await navigator.clipboard?.writeText(shareText); setSharedPost(post.id); } catch { /* User cancelled sharing. */ } };

  return <section className="trending-screen" aria-label="Inspectra live issue feed">
    <div className="flow-topbar trending-topbar"><BackButton onClick={onClose} label="Close trending" /><div><p className="section-kicker">CAMPUS PULSE</p><h2>Trending</h2></div></div>
    <div className="trending-tabs" role="tablist"><button className={activeFeedTab === "create" ? "selected" : ""} type="button" role="tab" onClick={() => setActiveFeedTab("create")}>Create post</button><button className={activeFeedTab === "feed" ? "selected" : ""} type="button" role="tab" onClick={() => setActiveFeedTab("feed")}>Trending <span>{posts.length}</span></button></div>
    {activeFeedTab === "create" ? <div className="create-post-card"><div className="composer-author"><UserAvatar username={username} image={userImage} /><div><strong>@{username}</strong><small>Posting to Campus Pulse</small></div></div><textarea className="post-textarea social-composer" value={text} maxLength={400} onChange={(event) => setText(event.target.value)} placeholder="Share an update… Use #hashtags and @mentions" rows={5} />{imageUrl && <div className="selected-post-image"><img src={imageUrl} alt="Selected upload" /><button type="button" onClick={() => { setImageUrl(""); setImageName(""); }} aria-label="Remove selected image">×</button><small>{imageName}</small></div>}<div className="composer-footer"><div className="post-media-actions"><label className="media-action" title="Add image"><span>▧</span>Image<input type="file" accept="image/*" onChange={chooseImage} /></label><label className="media-action" title="Take image"><span>◉</span>Camera<input type="file" accept="image/*" capture="environment" onChange={chooseImage} /></label></div><span className="post-character-count">{text.length}/400</span></div><button className="publish-button" type="button" disabled={!readyToPost} onClick={publish}>Post to Trending</button></div> : <div className="live-feed">{posts.map((post) => <article className="social-post" key={post.id}><div className="social-post-header"><UserAvatar username={post.handle} image={post.avatar || ""} /><div><strong>{post.name}</strong><small>@{post.handle} · Just now</small></div>{post.featured && <span className="verified-post">OFFICIAL</span>}</div><p className="social-post-copy">{post.text}</p>{post.image ? <img className="post-image" src={post.image} alt="Post attachment" /> : post.featured ? <div className="featured-post-image"><span>✓</span><div><b>Issue resolved</b><small>Before/after proof verified by campus facilities</small></div></div> : null}<div className="tag-row">{post.tags.map((tag) => <button type="button" key={tag}>{tag}</button>)}</div><div className="post-actions"><button className={post.liked ? "liked" : ""} type="button" onClick={() => toggleLike(post.id)}>♥ <span>{post.likes}</span></button><button type="button" onClick={() => setReplyingTo(replyingTo === post.id ? null : post.id)}>◌ <span>{post.replies}</span></button><button type="button" onClick={() => sharePost(post)}>↗ <span>{sharedPost === post.id ? "Shared" : post.shares}</span></button></div>{replyingTo === post.id && <div className="reply-composer"><UserAvatar username={username} image={userImage} /><input value={replyText} onChange={(event) => setReplyText(event.target.value)} placeholder={`Reply to @${post.handle}`} /><button type="button" onClick={() => sendReply(post.id)}>Reply</button></div>}</article>)}</div>}
  </section>;
}

function CommunityList({ onCreate, onOpen, username, userImage }: { onCreate: () => void; onOpen: (name: string) => void; username: string; userImage: string }) {
  return (
    <section className="community-screen" aria-label="Communities">
      <div className="screen-title-row"><div><p className="section-kicker">YOUR SPACES</p><h2>Communities</h2></div><div className="community-user-chip"><UserAvatar username={username} image={userImage} /><span>@{username}</span></div></div>
      <button className="new-community" type="button" onClick={onCreate}>
        <span className="new-community-icon" aria-hidden="true"><img src="/assets/people-community-svgrepo-com.svg" alt="" /><b>+</b></span>
        <span><strong>New community</strong><small>Create a space and share the join link</small></span>
      </button>
      <div className="community-list">
        {communityGroups.map((group) => (
          <button className="community-row" key={group.name} type="button" onClick={() => onOpen(group.name)}>
            <span className={`community-avatar ${group.tone}`}>{group.initials}</span>
            <span className="community-copy"><strong>{group.name}</strong><small>{group.detail}</small><em>{group.preview}</em></span><time>{group.date}</time>
          </button>
        ))}
      </div>
    </section>
  );
}

function App() {
  const [activeTab, setActiveTab] = useState<ActiveView>(initialTab);
  const [communityStep, setCommunityStep] = useState<CommunityStep>(initialCommunityStep);
  const [selectedCommunity, setSelectedCommunity] = useState(requestedJoin || requestedGroup || (previewHash === "events-clubs" || previewHash === "events-info" ? "Events & Clubs" : "Campus Connect"));
  const [profileImage, setProfileImage] = useState("");
  const [username, setUsername] = useState("campus_user");
  const [userImage, setUserImage] = useState("");
  const [isRegistered, setIsRegistered] = useState(true);
  const groupChatOpen = activeTab === "Community" && communityStep === "chat";

  useEffect(() => {
    if (!groupChatOpen) return;

    const viewport = window.visualViewport;
    const syncChatViewport = () => {
      const height = viewport?.height ?? window.innerHeight;
      document.documentElement.style.setProperty("--chat-visible-height", `${height}px`);
      document.documentElement.style.setProperty("--chat-visible-top", `${viewport?.offsetTop ?? 0}px`);
      window.scrollTo(0, 0);
    };

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    syncChatViewport();
    viewport?.addEventListener("resize", syncChatViewport);
    viewport?.addEventListener("scroll", syncChatViewport);

    return () => {
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
      document.documentElement.style.removeProperty("--chat-visible-height");
      document.documentElement.style.removeProperty("--chat-visible-top");
      viewport?.removeEventListener("resize", syncChatViewport);
      viewport?.removeEventListener("scroll", syncChatViewport);
    };
  }, [groupChatOpen]);

  const showCommunity = () => { setActiveTab("Community"); setCommunityStep("list"); };
  const openCommunity = (name: string) => { setSelectedCommunity(name); setCommunityStep("chat"); };
  const createCommunity = (name: string) => { setSelectedCommunity(name); setCommunityStep("details"); };
  const shareCommunityInvite = () => {
    const inviteUrl = `${window.location.origin}/?join=${encodeURIComponent(selectedCommunity)}`;
    const message = `Join my Inspectra community “${selectedCommunity}”: ${inviteUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  };
  const updateProfileImage = (file: File | undefined) => { setProfileImage(file ? URL.createObjectURL(file) : ""); };
  const updateUserImage = (file: File | undefined) => { setUserImage(file ? URL.createObjectURL(file) : ""); };

  return <main className={`mobile-canvas ${groupChatOpen ? "group-chat-open" : ""}`}>
    {!groupChatOpen && <header className="app-header" aria-label="Inspectra application header"><button className="header-icon" type="button" aria-label="Report an issue"><img src="/assets/report-svgrepo-com.svg" alt="" /></button><h1 className="wordmark">Inspectra</h1><div className="header-actions"><button className="header-icon" type="button" aria-label="View report alerts"><img src="/assets/report-exclamation-alert-svgrepo-com.svg" alt="" /></button>{isRegistered && <button className="header-profile-button" type="button" onClick={() => setActiveTab("Profile")} aria-label="Open profile"><UserAvatar username={username} image={userImage} /></button>}</div></header>}
    {activeTab !== "Community" && activeTab !== "Trending" && activeTab !== "Profile" && <section className="header-preview" aria-label="Header preview area" />}
    {activeTab === "Community" && communityStep === "list" && <CommunityList onCreate={() => setCommunityStep("intro")} onOpen={openCommunity} username={username} userImage={userImage} />}
    {activeTab === "Community" && communityStep === "intro" && <NewCommunityIntro onClose={() => setCommunityStep("list")} onStart={() => setCommunityStep("setup")} />}
    {activeTab === "Community" && communityStep === "setup" && <NewCommunitySetup onBack={() => setCommunityStep("intro")} onComplete={createCommunity} />}
    {activeTab === "Community" && communityStep === "details" && <CommunityDetails name={selectedCommunity} onBack={() => setCommunityStep("list")} onShare={shareCommunityInvite} onOpenChat={() => setCommunityStep("chat")} />}
    {activeTab === "Community" && communityStep === "join" && <CommunityJoin name={selectedCommunity} onJoin={() => setCommunityStep("chat")} />}
    {activeTab === "Community" && communityStep === "chat" && <GroupChat name={selectedCommunity} profileImage={profileImage} userImage={userImage} username={username} onBack={() => setCommunityStep("list")} onInfo={() => setCommunityStep("info")} />}
    {activeTab === "Community" && communityStep === "info" && <GroupInfo name={selectedCommunity} profileImage={profileImage} onBack={() => setCommunityStep("chat")} onProfileChange={updateProfileImage} />}
    {activeTab === "Trending" && <TrendingScreen onClose={() => setActiveTab("Chats")} username={username} userImage={userImage} />}
    {activeTab === "Profile" && <ProfileScreen username={username} image={userImage} onBack={() => setActiveTab("Chats")} onUsernameChange={setUsername} onImageChange={updateUserImage} onLogout={() => { setIsRegistered(false); setActiveTab("Chats"); }} />}
    {!groupChatOpen && <nav className="bottom-navigation" aria-label="Primary navigation">
      <button className={`nav-item ${activeTab === "Chats" ? "active" : ""}`} type="button" onClick={() => setActiveTab("Chats")}><span className="nav-icon chat-icon" aria-hidden="true" /><span>Chats</span></button>
      <button className={`nav-item ${activeTab === "Community" ? "active" : ""}`} type="button" onClick={showCommunity}><span className="nav-icon community-icon" aria-hidden="true" /><span>Community</span></button>
      <button className={`nav-item ${activeTab === "AI" ? "active" : ""}`} type="button" onClick={() => setActiveTab("AI")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 13.6 8l5.1 1.6-5.1 1.6-1.6 5.2-1.6-5.2-5.1-1.6L10.4 8 12 2.8Z" /><path d="m18.3 14 .7 2.2L21.2 17l-2.2.7-.7 2.2-.7-2.2-2.2-.7 2.2-.8.7-2.2Z" /></svg><span>AI</span></button>
      <button className={`nav-item ${activeTab === "Trending" ? "active" : ""}`} type="button" onClick={() => setActiveTab("Trending")}><span className="nav-icon trending-icon" aria-hidden="true" /><span>Trending</span></button>
      <button className={`trending-fab ${activeTab === "Camera" ? "active" : ""}`} type="button" aria-label="Open camera" onClick={() => setActiveTab("Camera")}><CameraIcon /></button>
    </nav>}
  </main>;
}

void prepareNativeShell();
createRoot(document.getElementById("root")!).render(<PrahariApp />);
