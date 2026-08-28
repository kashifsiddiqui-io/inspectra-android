# Institute Updates Chat Integration

This frontend ports the useful visual patterns from the three team submissions into the Oculus React and TypeScript app. It does not paste the original CDN/Tailwind pages or their global JavaScript into the application.

## Preserved task ownership

- **Aleena Afroz — chat header and message bubbles:** private-channel heading, message alignment, sender identity and official update treatment.
- **Ayesha Sharmeen — message composer:** text composer, attachment choices, camera choice, quick actions, send/microphone state and voice-update demo.
- **Fatima Zohra — shared content and details:** media gallery, document list and private-channel details sheet.

## Private community hub

- **Institute Updates first opens a verified community directory**, not one direct chat. It lists multiple communities with their latest update, member count and status.
- Tapping a community opens that community’s dedicated chat. The chat back button returns to the community directory; the Live Issues back button remains in the directory header.
- The directory includes two explicit paths: **Create a community** and **My communities**.
- Creating a community collects its name and purpose, then presents a copy/share invite link.
- The invite link is deliberately an invitation to request membership, not public access. The recipient must later pass Google or college-email verification and be approved by the backend.
- Every visible community has a **Share** action. It creates a WhatsApp-ready message containing that community’s invite link; the same action appears in the community chat header.
- **My communities** lists the communities created by the current user and lets them reopen each private invite link. New demo communities are also added to the directory and open as their own chat.

## SIH26095 / PRD guardrails

- The feature is called **Institute Updates**, not a public WhatsApp-like group.
- It is visually and functionally tied to a verified institute and a linked live issue.
- Public auto-join, public posting and public forwarding are intentionally excluded. A WhatsApp-shared invite does not grant access by itself.
- The current implementation is frontend-only: text, selected image/file previews, voice-update interactions, community creation and invite links are local demo state. Google verification, approval, persistence, actual media upload, moderation and notifications will be connected only with the backend.
