<div align="center">

# PingPong — Backend

**A zero-knowledge, end-to-end encrypted real-time messaging & calling backend.**

Built with **Node.js (ESM)**, **Express 5**, **WebSockets (`ws`)**, **PostgreSQL**, **WebRTC Signaling**, and **Firebase Cloud Messaging**.

<p>
  <a href="https://pingpong-a3df.onrender.com/"><img src="https://img.shields.io/badge/Live_Deployment-Render-46E3B7?style=for-the-badge&logo=render&logoColor=white" alt="Live Deployment" /></a>
  <a href="https://github.com/sifat5532/PingPong-Frontend"><img src="https://img.shields.io/badge/Frontend-PingPong--Frontend-6366F1?style=for-the-badge&logo=github&logoColor=white" alt="Frontend Repo" /></a>
  <a href="https://github.com/sifat5532/PingPong"><img src="https://img.shields.io/badge/Backend-PingPong-0F172A?style=for-the-badge&logo=github&logoColor=white" alt="Backend Repo" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Node.js-ES_Modules-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express-5.x-000000?style=flat-square&logo=express&logoColor=white" alt="Express 5" />
  <img src="https://img.shields.io/badge/PostgreSQL-pg-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/WebSocket-ws-010101?style=flat-square&logo=socketdotio&logoColor=white" alt="WebSocket" />
  <img src="https://img.shields.io/badge/Validation-Zod_v4-3E67B1?style=flat-square&logo=zod&logoColor=white" alt="Zod v4" />
  <img src="https://img.shields.io/badge/Push-Firebase_Admin-FFCA28?style=flat-square&logo=firebase&logoColor=black" alt="Firebase Admin" />
</p>

[Live App](https://pingpong-a3df.onrender.com/) · [Frontend Repository](https://github.com/sifat5532/PingPong-Frontend) · [Report a Bug](https://github.com/sifat5532/PingPong/issues)

</div>

---

## Table of Contents

- [About](#about)
- [Features](#features)
- [How It Works](#how-it-works)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Backend Endpoints](#backend-endpoints)
  - [REST API](#rest-api)
  - [WebSocket API](#websocket-api)
- [Project Structure](#project-structure)
- [Security](#security)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)
- [Contributors](#contributors)

---

## About

**PingPong** is a privacy-first, multi-device, end-to-end encrypted (E2EE) chat and calling platform. This repository hosts the **backend relay server** that powers real-time messaging, group management, encrypted media storage, WebRTC signaling for direct voice & video calls, push wake-ups, presence tracking, and encrypted device-to-device history transfers.

> **Zero-Knowledge Relay:** The server never stores plaintext messages or private keys. Encrypted envelopes are persisted only in a short-lived `pending_messages` relay queue per recipient device and deleted immediately once acknowledged.

### Related Links

| Resource | URL |
| :--- | :--- |
| 🚀 **Live Deployment** | https://pingpong-a3df.onrender.com/ |
| 🎨 **Frontend Repository** | https://github.com/sifat5532/PingPong-Frontend |
| ⚙️ **Backend Repository** | https://github.com/sifat5532/PingPong |

---

## Features

| Category | Feature | Details |
| :--- | :--- | :--- |
| **Security & E2EE** | 🔐 **Encrypted Messaging** | Per-device `libsodium` `crypto_box` public keys (32 bytes); server stores and relays opaque binary `ciphertext` blobs (`bytea`, max 1 MiB) |
| **Conversations** | 💬 **Single Chat** | 1-on-1 direct conversations enforced by canonical `direct_key` (`smallerId:largerId`) and PostgreSQL trigger guards |
| **Conversations** | 👥 **Group Chat** | Create groups, add/kick members, promote admins, leave/delete groups, and upload group pictures (with DB constraint guaranteeing ≥ 1 active admin) |
| **Rich Messaging** | 😄 **Reaction in Chat** | Delivered inside encrypted client-side message envelopes without exposing reactions to the server |
| **Rich Messaging** | ↩️ **Reply to a Message** | Client-side threaded replies relayed end-to-end encrypted through the same envelope pipeline |
| **Rich Messaging** | ↪️ **Forward Message** | Forward messages across chats inside encrypted envelopes managed by the client |
| **Rich Messaging** | ✏️ **Edit Message (within 10 mins)** | Encrypted edit operations supported within a 10-minute window on the client |
| **Rich Messaging** | 🗑️ **Delete Message (for me / everyone)** | Encrypted delete-for-everyone events relayed to peers plus delete-for-me local handling, alongside server-side media blob deletion |
| **Media** | 📎 **Media Sending** | Upload up to 5 encrypted binary files per request (max 25 MB each), stored with a 30-day expiry and hourly cleanup job |
| **Calling** | 📞 **Voice Calling (Direct only)** | WebRTC signaling over WebSocket with STUN & optional Metered TURN relay, ring timeout (45s), busy detection, and multi-device ringing |
| **Calling** | 🎥 **Video Calling (Direct only)** | Direct 1-on-1 video call signaling with ICE candidate relay and mid-call video toggle payloads |
| **Real-Time** | ⌨️ **Typing Indicator** | Instant `typing:startOrEnd` events scoped to the open conversation, auto-cleared if the socket disconnects |
| **Real-Time** | 🟢 **Active Status** | Live online/offline `presence:update` broadcasts with a 5-second offline grace period and `last_seen_at` tracking |
| **Receipts** | ✓✓ **Delivered Indicator** | Per-device WS ACK deletes queued messages and tracks `last_delivered_msg_seq_num` per member |
| **Receipts** | 👀 **Seen Indicator** | Tracks `last_seen_msg_seq_num` per member and notifies sender devices in real time |
| **Identity** | 🖼️ **Profile Picture** | Upload JPEG, PNG, or WEBP avatars (max 5 MB), auto-oriented and resized to `256×256` JPEG via `sharp` |
| **Multi-Device** | 📲 **History Transfer** | Link a new device (up to 5 active devices/user) and transfer encrypted chat history (up to 100 MB raw stream) using a one-time hashed transfer code |

---

## How It Works

### 1. End-to-End Encrypted Message Relay

1. Each device registers a `public_key` during login (`POST /auth/login`).
2. The sender encrypts the message (or reaction, reply, forward, edit, or delete event) separately for **every active recipient device**—including the sender's own other devices.
3. The server receives `message:send` over WebSocket, validates all target device IDs belong to the conversation, atomically increments `conversations.last_seq`, and inserts one row per recipient device into `pending_messages`.
4. The server immediately returns `{ sent: true, seq_num }` to the sender.
5. In the background, each recipient device receives `message:receive` with an `ack_id`:
   - **Online & ACKed** → row is deleted from `pending_messages`, `last_delivered_msg_seq_num` is updated, and the sender receives `message:delivered`.
   - **Offline or timed out** → a high-priority data-only **FCM push** wakes the device to sync pending messages via WebSocket or HTTP.
6. When the recipient opens the conversation and emits `message:seen`, the server advances `last_seen_msg_seq_num` and notifies the sender's devices.

```mermaid
sequenceDiagram
    participant A as Sender Device
    participant S as PingPong Server
    participant DB as PostgreSQL
    participant B as Recipient Device
    participant FCM as Firebase FCM

    A->>S: WS message:send (per-device ciphertexts)
    S->>DB: Lock convo, increment last_seq, insert pending_messages
    DB-->>S: seq_num
    S-->>A: response { sent: true, seq_num }
    S->>B: WS trigger message:receive (ack_id)
    alt Device B Online & ACKs within 5s
        B-->>S: WS ack (ack_id)
        S->>DB: Delete pending row & update last_delivered_msg_seq_num
        S->>A: WS trigger message:delivered
    else Device B Offline / No ACK
        S->>FCM: High-priority data push (new_message)
        FCM-->>B: Wake app to fetch pending messages
    end
```

### 2. Direct Voice & Video Calling (WebRTC Signaling)

- Calls are **in-memory only** and restricted to **direct conversations** (blocked users cannot call each other).
- Call flow: fetch ICE/TURN servers (`call:iceServers`) → send SDP offer (`call:start`) → server rings all callee devices via WS/FCM (45s timeout) → first device to send `call:answer` claims the call and stops ringing on the user's other devices → ICE candidates and video toggles flow via `call:signal` → ended cleanly via `call:end` (or 15s after socket disconnect).

### 3. Device-to-Device History Transfer

```mermaid
sequenceDiagram
    participant Old as Existing Device (A)
    participant S as PingPong Server
    participant New as New Device (B)

    Old->>S: POST /history/get-transfer-code
    S-->>Old: One-time transfer_code (valid 30m, SHA-256 hashed in DB)
    New->>S: POST /history/get-data/:transfer_code (with B's public_key)
    S->>Old: WS trigger history:send { uploadId, public_key }
    Old->>S: POST /history/upload-data/:uploadId (encrypted binary stream, max 100 MB)
    S-->>New: { accessToken, refreshToken, device_id, sender_public_key, history_data }
    S->>Old: WS trigger history:sendSuccessful { device_id }
```

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Runtime** | Node.js (ES Modules, `"type": "module"`) |
| **HTTP Framework** | Express 5 (`express`) |
| **Real-Time Transport** | WebSockets (`ws`) with 30s ping/pong heartbeat |
| **Database** | PostgreSQL (`pg`) with custom advisory-locked checksum migrations |
| **Validation** | Zod v4 (`zod`) + `dotenv` |
| **Authentication & Security** | JWT (`jsonwebtoken`, HS256), `bcrypt`, Node `crypto` (SHA-256 token hashing) |
| **File Uploads & Imaging** | `multer` (disk & memory storage) + `sharp` (resize & orientation fix) |
| **Push Notifications** | Firebase Admin SDK (`firebase-admin` / FCM data-only high-priority pushes) |
| **Voice / Video Relay** | WebRTC signaling + Google STUN & Metered TURN (`sg.relay.metered.ca`) |

---

## Architecture

PingPong follows a **modular, feature-sliced layered architecture** (`routes/ws` → `controller` → `service` → `repository`) with shared infrastructure for PostgreSQL pooling, WebSocket routing, ACK tracking, error handling, and push notifications.

```mermaid
flowchart LR
    subgraph Clients["Clients (Android / iOS / Web)"]
        C1["Device A"]
        C2["Device B"]
    end

    subgraph Server["PingPong Backend (Node.js + HTTP Server)"]
        REST["Express 5 REST API\n/auth /profile /chat\n/conversations /groups\n/mediaSend /history"]
        WS["WebSocket Server (/ws)\nws.router + auto-loaded *.ws.js\nack.js + connection.manager"]
        SVC["Domain Services\nAuth, Chat, Group, Calling\nRealtime, Delivery, Media, History"]
        MEM["In-Memory State\nActive Calls, Pending ACKs\nOnline Sockets, Offline Timers"]
    end

    subgraph Storage["Persistence & External Services"]
        PG["PostgreSQL\nusers, devices, refresh_tokens\nconversations, conversation_members\npending_messages, media_blobs\nblocks, history_transfer"]
        FS["Local Disk Storage\nuploads/dps, uploads/groupPic\nuploads/media"]
        FCM["Firebase Cloud Messaging\n(Data-only High-Priority Push)"]
        TURN["STUN / Metered TURN"]
    end

    C1 <-->|HTTPS + Bearer JWT| REST
    C2 <-->|HTTPS + Bearer JWT| REST
    C1 <-->|WSS + Bearer JWT| WS
    C2 <-->|WSS + Bearer JWT| WS
    REST --> SVC
    WS --> SVC
    SVC <--> MEM
    SVC <--> PG
    SVC <--> FS
    SVC --> FCM
    SVC -.-> TURN
    FCM -.->|Wake-up| C2
```

### Core Architectural Choices

- **Single-port HTTP + WS:** Both REST and `/ws` attach to the same `http.createServer(app)` instance.
- **Auto-discovered WS handlers:** `src/ws/handler.js` recursively imports every `*.ws.js` file under `src/`, registering event handlers and their Zod schemas automatically.
- **Database-enforced invariants:** PostgreSQL triggers prevent unauthorized users from joining direct chats and ensure every active group retains at least one active admin (deferred constraint trigger).
- **Custom migration runner:** `src/migration/migrate.js` uses `pg_advisory_lock`, stores SHA-256 checksums in `db_migration`, and refuses to run if an already-applied SQL file was modified.
- **Graceful multi-device connection management:** Maps sockets by `device_id`, `user_id`, and `conversation_id`. Reconnecting the same device closes the stale socket with code `4000`.

---

## Getting Started

### Prerequisites

- **Node.js** `>= 20` (recommended for modern ESM & `fs.readdirSync(..., { recursive: true })` support)
- **PostgreSQL** `>= 14`
- **Firebase Service Account JSON** (required for FCM push notifications)
- *(Optional)* **Metered TURN credentials** for reliable WebRTC calls across restrictive NATs

### 1. Clone & Install

```bash
git clone https://github.com/sifat5532/PingPong.git
cd PingPong
npm install
```

### 2. Configure Environment

Copy the example environment file and fill in your credentials:

```bash
cp .env.example .env
```

Place your Firebase service account JSON at the path specified by `FIREBASE_SERVICE_ACCOUNT_PATH` (for example, `./secrets/firebase-service-account.json`, which is git-ignored).

### 3. Run Database Migrations

```bash
npm run migrate
```

This creates the `db_migration` tracking table and applies all SQL migrations in `migration/` (`001` through `005`) inside transactions.

### 4. Start the Server

```bash
# Development (auto-reload with node --watch)
npm run dev

# Production
node src/server.js
```

When running with `HOST=0.0.0.0`, the server logs both the local URL and LAN IPv4 addresses so mobile devices on the same Wi-Fi network can connect directly.

---

## Environment Variables

All variables are validated at startup via Zod in [`src/config/env.js`](src/config/env.js).

| Variable | Required | Default | Description |
| :--- | :---: | :---: | :--- |
| `PORT` | No | `3000` | Port the HTTP & WebSocket server listens on (`1`–`65535`) |
| `HOST` | No | `0.0.0.0` | Network interface to bind to |
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection URL (`postgres://user:pass@host:5432/db`) |
| `JWT_SECRET` | **Yes** | — | HS256 signing secret (minimum **32 characters**) |
| `ACCESS_TOKEN_EXP_SECONDS` | **Yes** | — | Access token lifetime in seconds (e.g. `900` = 15 min) |
| `REFRESH_TOKEN_EXP_SECONDS` | **Yes** | — | Refresh token lifetime in seconds (e.g. `604800` = 7 days) |
| `NODE_ENV` | **Yes** | — | One of `development`, `production`, or `test` |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Optional* | — | Path to Firebase Admin service account JSON (*required when Firebase messaging initializes) |
| `METERED_TURN_USERNAME` | Optional | — | Metered TURN username (falls back to STUN-only if omitted) |
| `METERED_TURN_CREDENTIAL` | Optional | — | Metered TURN credential |

---

## Backend Endpoints

Protected routes require the header:

```http
Authorization: Bearer <accessToken>
```

### REST API

#### General & Static Assets

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/` | No | Health check (`Hello, World!`) |
| `GET` | `/dps/:filename` | No | Serves uploaded user profile pictures (`uploads/dps`) |
| `GET` | `/groupPic/:filename` | No | Serves uploaded group pictures (`uploads/groupPic`) |

#### Authentication (`/auth`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `POST` | `/auth/register` | No | Register a new user (`username`, `name`, `email`, `password`) |
| `POST` | `/auth/login` | No | Authenticate & register a device with `public_key` and `fcm_token` (max 5 devices/user) |
| `POST` | `/auth/refresh-token` | No | Rotate refresh token and issue a new access token (reuse triggers device revocation) |
| `POST` | `/auth/logout` | Yes | Revoke the device session associated with the provided `refresh_token` |

#### Profile (`/profile`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `POST` | `/profile/uploadDP` | Yes | Upload profile picture (`multipart/form-data`, field `dp`, JPEG/PNG/WEBP, max 5 MB → resized `256×256` JPEG) |
| `POST` | `/profile/updateprofile` | Yes | Update `username`, `name`, `email`, and/or `bio` |
| `GET` | `/profile/getUser/:userId` | Yes | Fetch a user's public profile |

#### Chat (`/chat`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/chat/pending-msgs/:conversationId` | Yes | Fetch queued encrypted messages for the authenticated device in a conversation |
| `POST` | `/chat/delete-received-msgs` | Yes | Delete acknowledged pending messages up to `last_seq_num` and trigger `message:delivered` |

#### Conversations (`/conversations`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/conversations` | Yes | List conversations for the authenticated user and device |
| `GET` | `/conversations/participants/:conversation_id` | Yes | Fetch participants and their active device public keys |

#### Groups (`/groups`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `POST` | `/groups/:conversationId/picture` | Yes | Upload/update group picture (field `pic`, JPEG/PNG/WEBP, max 5 MB → resized `512×512`) and notify members |

#### Encrypted Media (`/mediaSend`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `POST` | `/mediaSend/:conversation_id/media` | Yes | Upload up to 5 encrypted media blobs (`files`, max 25 MB each); returns `mediaIds` |
| `GET` | `/mediaSend/media/:media_id` | Yes | Stream encrypted media blob (`application/octet-stream`, member access only) |
| `DELETE` | `/mediaSend/media` | Yes | Delete media blobs by `media_ids` array and broadcast `media:deleted` |

#### History Transfer (`/history`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `POST` | `/history/get-transfer-code` | Yes | Generate a one-time transfer code (30 min TTL, 2 min cooldown) |
| `POST` | `/history/get-data/:transfer_code` | No | New device redeems code, requests history from online source device, logs in & receives encrypted payload |
| `POST` | `/history/upload-data/:uploadId` | Yes | Source device uploads raw encrypted history stream (`application/octet-stream`, max 100 MB) |

---

### WebSocket API

Connect to `ws://<host>:<port>/ws` (or `wss://` in production) with the header:

```http
Authorization: Bearer <accessToken>
```

- **Max payload:** `1 MiB`
- **Heartbeat:** Server pings every `30s`; unresponsive sockets are terminated
- **Envelope format:**
  - Request (client → server): `{ "type": "request", "event": "<event>", "ack_id": "<id>", "data": { ... } }`
  - Response (server → client): `{ "type": "response", "success": true, "event": "<event>", "ack_id": "<id>", "data": { ... } }`
  - Trigger (server → client): `{ "type": "trigger", "event": "<event>", "ack_id": "<uuid>", "data": { ... } }`
  - ACK (client → server): `{ "type": "ack", "ack_id": "<uuid>" }`

<details>
<summary><strong>Client → Server Requests (18 events)</strong></summary>

| Domain | Event | Description |
| :--- | :--- | :--- |
| **Chat** | `message:send` | Send encrypted message envelopes to recipient devices in the opened conversation |
| **Chat** | `conversation:openOrExit` | Open (with `last_message_seq_num`) or exit a conversation; returns direct peer presence |
| **Chat** | `message:seen` | Mark messages seen up to `last_seq_num` and notify the sender |
| **Chat** | `conversation:create` | Create or fetch a `direct` chat, or create a new `group` chat |
| **Groups** | `group:addMembers` | Add users to a group (validates existence and block lists) |
| **Groups** | `group:makeAdmin` | Promote an active member to admin *(admin only)* |
| **Groups** | `group:kick` | Remove a member from the group *(admin only)* |
| **Groups** | `group:leave` | Leave a group (auto-promotes oldest member if last admin, or deletes if empty) |
| **Groups** | `group:delete` | Permanently delete a group *(admin only)* |
| **Groups** | `group:members` | Fetch group metadata and member list |
| **Calling** | `call:iceServers` | Retrieve STUN and optional Metered TURN ICE server configuration |
| **Calling** | `call:pending` | Check for an incoming ringing call or active call on reconnect |
| **Calling** | `call:start` | Start a direct voice or video call with SDP offer |
| **Calling** | `call:answer` | Answer an incoming call with SDP answer |
| **Calling** | `call:signal` | Relay ICE candidates or media control signals (e.g., video toggle) |
| **Calling** | `call:end` | End, decline, report busy, or fail a call |
| **Realtime** | `typing:startOrEnd` | Broadcast typing state (`start` / `end`) inside the opened conversation |
| **Users** | `user:search` | Search users by query (min 2 chars, limit 1–20) |

</details>

<details>
<summary><strong>Server → Client Triggers & Events</strong></summary>

| Event | Triggered When |
| :--- | :--- |
| `message:receive` | Live encrypted message arrives or pending queue syncs on connect |
| `message:delivered` | Recipient device ACKs a message (or deletes received pending messages) |
| `message:seen` | Recipient reads messages up to `last_seq_num` |
| `message:receipts_status` | Sent on WS connect with latest delivered/seen sequence numbers |
| `convoparticipants:info` | New conversation created or group members added |
| `typing:startOrEnd` | Another participant starts/stops typing (or disconnects while typing) |
| `presence:update` | Direct peer comes online or goes offline (with `last_seen_at`) |
| `device:new` | User logs in on a new device (syncs new `public_key` to peers & own devices) |
| `device:loggedout` | A device logs out, is replaced by FCM token, or is revoked due to token reuse |
| `group:admin_changed` | A group member is promoted to admin |
| `group:removed` | Current user left or was kicked from a group |
| `group:member_removed` | Another member left or was kicked (includes `new_admin_id` if reassigned) |
| `group:deleted` | A group was deleted by an admin |
| `group:picture_changed` | Group picture was updated (WS only, includes cache-busting `?v=`) |
| `media:deleted` | Encrypted media blob(s) were deleted |
| `history:send` | New device requested history transfer (`uploadId`, requester `public_key`) |
| `history:sendSuccessful` | History transfer finished and new device was registered |
| `call:incoming` | Incoming direct voice/video call with caller info and SDP offer |
| `call:answered` | Callee answered the call with SDP answer |
| `call:signal` | Peer ICE candidate or call signal forwarded |
| `call:end` | Call ended, declined, missed (45s timeout), answered elsewhere, or disconnected |

</details>

---

## Project Structure

```text
PingPong/
├── migration/                       # Ordered PostgreSQL SQL migrations (checksum-verified)
│   ├── 001initialSchema.sql
│   ├── 002lastMsgSeenCol.sql
│   ├── 003media_blobs.sql
│   ├── 004historyTransfer.sql
│   └── 005historyTransferUsedAt.sql
├── src/
│   ├── app.js                       # Express app, static mounts, route wiring, error handler
│   ├── server.js                    # HTTP + WebSocket bootstrap & LAN IP logging
│   ├── auth/                        # Registration, login, JWT rotation, device revocation
│   ├── calling/                     # Direct WebRTC signaling, in-memory calls, Metered TURN
│   ├── chat/                        # Encrypted relay queue, receipts, conversation create/open
│   ├── config/env.js                # Zod-validated environment configuration
│   ├── conversation/                # Conversation listing & participant device keys
│   ├── db/pool.js                   # pg Pool & withTransaction helper
│   ├── delivery/                    # Pending message batch fetching & ACK deletion
│   ├── errors/AppError.js           # Custom typed HTTP/WS errors
│   ├── firebase/                    # Firebase Admin init & chunked FCM push delivery
│   ├── group/                       # Group membership, roles, picture upload & notifications
│   ├── history/                     # One-time code & raw stream history transfer relay
│   ├── mediaSend/                   # Encrypted media upload, member-gated download, TTL cleanup
│   ├── middlewares/                 # Zod request validator & global error handler
│   ├── migration/migrate.js         # Advisory-locked SQL migration runner
│   ├── profile/                     # Avatar upload (sharp) & profile read/update
│   ├── realtime/                    # Typing indicator & presence with 5s grace period
│   ├── syncPending/                 # Auto-sync queued messages on WebSocket connection
│   ├── user/                        # WebSocket user search
│   └── ws/                          # WS server, JWT upgrade auth, ACK tracker, handler loader
├── .env.example                     # Sample environment variables
├── .gitignore                       # Ignores .env, uploads/, secrets/, node_modules/
└── package.json                     # Dependencies & scripts (dev, migrate)
```

---

## Security

- **End-to-End Encryption (Zero-Knowledge Server):** Clients exchange per-device `libsodium` `crypto_box` public keys (32 bytes). The backend stores only opaque `bytea` ciphertexts in `pending_messages` and raw encrypted files in `uploads/media`.
- **Short-Lived JWTs & Refresh Token Rotation:** Access tokens use HS256 with unique `jti` claims; refresh tokens are 48-byte CSPRNG values stored only as **SHA-256 hashes**. Reusing a previously used refresh token triggers **automatic device revocation**.
- **Timing-Attack Mitigation:** Login compares passwords against a precomputed `DUMMY_HASH` when an account isn't found so response timing remains uniform.
- **Strict Input Validation:** Every REST endpoint and WebSocket event is validated against strict **Zod v4** schemas (`pending_messages` ciphertext capped at 1 MiB, unique recipients enforced, UUID checks, regex username/email checks).
- **One-Time History Transfer Codes:** 48-byte random transfer codes are stored SHA-256 hashed, locked with `FOR UPDATE` inside a transaction to prevent race conditions, expire after **30 minutes**, and enforce a **2-minute** request cooldown. Only the authorized source device can upload to a given `uploadId`.
- **Device Cap & Session Isolation:** Users are capped at **5 active devices**. Every WS upgrade verifies both the JWT and that the device has not been logged out/revoked.
- **Upload Hardening & Access Control:** Profile and group avatars verify MIME type (`jpeg`, `png`, `webp`), enforce a 5 MB limit, and re-encode via `sharp`. Media downloads check active conversation membership before streaming.
- **Database Integrity Guards:** Direct conversation membership and minimum group admin rules are enforced inside PostgreSQL via triggers.
- **Secret Hygiene:** `.env`, `uploads/`, and `secrets/` are excluded in `.gitignore`.

---

## Roadmap

- [ ] Group voice & video calling
- [ ] Cloud/object storage adapter (e.g. S3 / Cloudflare R2) for encrypted media blobs
- [ ] Dedicated automated unit & integration test suite
- [ ] Disappearing messages & server-side mute/block management endpoints
- [ ] Redis/pub-sub adapter for horizontal scaling of WebSockets & active call state
- [ ] Swagger / OpenAPI specification for REST endpoints
- [ ] Rate limiting & structured logging (e.g. Pino)

---

## Contributing

Contributions are welcome! To contribute:

1. **Fork** the repository
2. Create a feature branch: `git checkout -b feat/your-feature`
3. Commit your changes: `git commit -m "feat: describe your change"`
4. Push to your branch: `git push origin feat/your-feature`
5. Open a **Pull Request** describing what changed and how you tested it

### Guidelines

- Follow the existing module convention (`*.routes.js`, `*.controller.js`, `*.service.js`, `*.repository.js`, `*.schema.js`, `*.ws.js`).
- Validate all new REST inputs and WebSocket payloads with **Zod**.
- **Never edit an already-applied migration** in `migration/`—the checksum check in `migrate.js` will reject it. Create a new numbered `.sql` file instead.
- Never commit `.env`, `secrets/`, or `uploads/`.

---

## License

No `LICENSE` file is currently included in this repository. All rights are reserved by the authors until a license is formally added.

---

## Contributors

| Contributor | Role / Git Identity |
| :--- | :--- |
| **Sifat Al Islam** | Author & Core Developer · [@sifat5532](https://github.com/sifat5532) |
| **Zarrin Tasnim Ishra** | Author & Core Developer · [@ZTIshra19](https://github.com/ZTIshra19) |

---

<div align="center">

Made with ❤️ for private, real-time communication.

**[Live Deployment](https://pingpong-a3df.onrender.com/)** · **[Frontend](https://github.com/sifat5532/PingPong-Frontend)** · **[Backend](https://github.com/sifat5532/PingPong)**

</div>
