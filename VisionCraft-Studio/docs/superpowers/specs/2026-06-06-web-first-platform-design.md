# VisionCraft Web-First Platform Design

## 1. Decision

VisionCraft should move its main product surface back to the web. The desktop app should stop being the primary delivery channel and become an internal demo, local GPU, or offline fallback tool. The WeChat Mini Program should be planned as a second client after the web backend is stable.

The recommended product shape is:

```text
Web App first
-> shared server backend on 57.158.25.133
-> image-processing adapter layer
-> WeChat Mini Program later
-> desktop app retained as internal/local tool
```

This direction fits the current project reality. The Electron app has already validated the product flow: login, mode selection, product workflows, before/after review, batch queue, export presets, and server-aware auth. The difficult part is no longer proving the UI idea; it is reducing installation, update, debugging, and local-environment friction for real users.

## 2. Product Goals

The next version should let a first-time user open a URL, understand the product in one minute, upload an image, choose a selling scenario, see a generated result, compare before/after, and download the output.

The first web product should focus on the strongest existing commercial path:

- Product background replacement.
- Batch listing preparation.
- Secondhand cleanup.
- Before/after quality review.
- Export and history.

Clothing try-on remains valuable, but it should stay clearly marked as a planned or experimental workflow until a real two-image model path is connected.

## 3. Users

Primary users are small ecommerce sellers, secondhand sellers, students demonstrating an AI product, and early testers who need a simple browser-based workflow.

These users should not see model terms, local bridge details, tracebacks, Python paths, or GPU setup wording in the normal interface. Technical state belongs in admin screens, logs, or diagnostics.

## 4. Architecture

### 4.1 Frontend

Build a dedicated web app as the main product frontend. It should reuse the product concepts from the desktop app, not necessarily the Electron shell itself.

Recommended screens:

- Login or guest entry.
- Mode selection.
- Mode-specific workbench.
- Task progress and result review.
- History and download.

The UI should be simple and user-facing. The strongest default path should be product background replacement. Advanced controls should remain hidden unless explicitly opened.

### 4.2 Backend

Use the existing Hong Kong server, `57.158.25.133`, as the shared backend. It should handle product operations, not heavy model inference at first.

Backend responsibilities:

- Account and guest session handling.
- Email-code login contract.
- Public app config.
- Upload intake.
- Job creation and status.
- Result metadata.
- History.
- Download links.
- Low-sensitive analytics events.
- Admin health checks.

The server should not expose secrets to the frontend. API keys, mail credentials, JWT secrets, and future OAuth secrets must stay in server-side environment files.

### 4.3 Image Processing Adapter

Image generation should sit behind an adapter boundary:

```text
Frontend -> Backend job API -> Processing adapter -> Result storage
```

Initial adapters can include:

- External image-generation API proxy for quick online results.
- Existing local VisionCraft bridge for internal demos.
- Future GPU worker if a suitable machine is available.

The first backend should not assume that `57.158.25.133` can run the full model pipeline. Unless the VPS has a strong NVIDIA GPU, running all image processing there would likely be slow and fragile.

### 4.4 Storage

The first version can store metadata in SQLite or a small database and store uploaded/result files on server disk under a controlled data directory.

Future production storage can move images to object storage, but that should not block the first web MVP.

### 4.5 WeChat Mini Program

The Mini Program should reuse the same backend API after the web product proves the flow.

Mini Program scope should be smaller:

- Login through WeChat when credentials are ready.
- Upload image.
- Choose mode.
- View result.
- Save/share result.

It should not be the first full product surface because Mini Program review, upload limits, domain requirements, login setup, and payment constraints add extra friction before the core workflow is stable.

### 4.6 Desktop App

The desktop app should remain useful, but not central.

Recommended role:

- Internal demo of richer workflows.
- Local GPU or local Python bridge mode.
- Backup for offline presentations.
- Reference implementation for product interaction patterns.

Avoid investing more effort in Windows installer polish until the web product has proven real usage.

## 5. Data Flow

### 5.1 Normal Web Task

1. User opens the web app.
2. User enters as guest or signs in by email.
3. User chooses a mode.
4. User uploads one or more images.
5. Backend creates a job and stores input metadata.
6. Backend sends the job to the selected processing adapter.
7. Frontend polls job status or receives progress updates.
8. Backend stores result metadata and output files.
9. Frontend shows before/after review.
10. User downloads output or returns to history.

### 5.2 Adapter Swap

The frontend should not know whether a result came from a third-party API, the local VisionCraft bridge, or a future GPU worker. It only sees job status, result URLs, and user-facing error messages.

## 6. API Shape

The first web backend should extend the existing control-plane idea.

Minimum endpoints:

```text
GET  /health
GET  /config
POST /auth/email/request-code
POST /auth/email/verify
POST /uploads
POST /jobs
GET  /jobs/:id
GET  /jobs
GET  /results/:id
POST /events
```

Optional later endpoints:

```text
GET  /me
GET  /usage
POST /jobs/:id/cancel
POST /exports
GET  /admin/health
```

## 7. Error Handling

The product should use user-facing states:

- Waiting for upload.
- Uploading.
- Queued.
- Generating.
- Ready.
- Needs retry.
- Service temporarily unavailable.

The user should not see tracebacks, raw provider errors, absolute server paths, tokens, or model internals. Detailed errors should go to logs with request IDs.

If the processing adapter fails, the job should keep a failed state and allow retry when safe. The frontend should preserve the uploaded image and chosen mode so users do not need to start over.

## 8. Security And Operations

Before public testing, harden the server:

- Use SSH key login.
- Disable password login after the key works.
- Keep only necessary ports open.
- Put secrets in `/etc/visioncraft/*.env` or equivalent server-side env files.
- Add HTTPS after a domain is bound.
- Do not commit passwords, API tokens, JWT secrets, SMTP secrets, or OAuth secrets.
- Rate-limit login and upload endpoints.
- Restrict upload file type and size.
- Avoid sending raw emails, local paths, images, or tokens to analytics events.

The currently shared server credential should be treated as exposed and rotated before any real public deployment.

## 9. Implementation Phases

### Phase 1: Web MVP Shell

Create a web-first product shell with login or guest entry, mode selection, upload, job status area, before/after layout, and download-ready result state. This phase can use demo results while the backend contract is wired.

### Phase 2: Backend Job System

Extend or replace the current Node control plane with upload, job, status, result, and history APIs. Keep it deployable on `57.158.25.133`.

### Phase 3: Real Processing Adapter

Connect one real processing path. The practical first choice is an external image-generation API proxy or a controlled local worker, because it avoids assuming the VPS can run full GPU inference.

### Phase 4: User-Facing Polish

Refine copy, empty states, result review, mobile responsiveness, upload constraints, progress states, and export presets. Add browser-level tests for the main flows.

### Phase 5: Mini Program Client

Build the WeChat Mini Program only after the web backend flow is stable. Reuse the same backend endpoints and keep the Mini Program workflow narrower than the web app.

### Phase 6: Desktop App Repositioning

Update desktop app docs and UI wording so it is clearly an internal/local version. Stop treating Windows packaging as the main release path.

## 10. Testing

The web product should have tests at three levels:

- Unit tests for pure workflow helpers, API clients, and state transitions.
- Server tests for auth, upload validation, job lifecycle, rate limits, and adapter failures.
- Browser tests for login, mode selection, upload, progress, before/after review, and download state.

Release verification should include:

```powershell
npm test
npm run build
npm run test:server
npm run verify:ui
```

Exact commands may change once the web app stack is chosen.

## 11. Non-Goals

The next implementation should not:

- Continue polishing the Windows installer as the main product.
- Promise real WeChat login before platform credentials and domain approval exist.
- Move all AI inference onto the VPS without confirming GPU capacity.
- Store secrets in frontend code.
- Build payment or subscriptions before the upload-to-result workflow is reliable.
- Rewrite unrelated model code unless the web flow requires a clean adapter.

## 12. Success Criteria

The direction is successful when:

- A user can try VisionCraft through a browser without installing anything.
- The server owns login, job state, and result history.
- The same backend can later support a WeChat Mini Program.
- Image processing can be swapped between API, local bridge, or future worker without rewriting the frontend.
- The desktop app is no longer blocking product delivery.
