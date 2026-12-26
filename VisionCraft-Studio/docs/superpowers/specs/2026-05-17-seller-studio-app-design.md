# VisionCraft Seller Studio App Design

## 1. Product Positioning

VisionCraft-Studio should evolve from a local AI image processing demo into an AI product-image workbench for small online sellers and individual resellers.

The product positioning is:

> VisionCraft Seller Studio is an AI product-image and listing-preparation app for small e-commerce sellers. It helps users turn ordinary product photos into publishable listing images through subject extraction, background cleanup, scene generation, batch processing, before/after quality review, and export packaging.

The first product focus is product background replacement plus batch listing preparation. Second-hand product cleanup and clothing try-on should be presented as natural expansion scenarios. Expert model controls should remain available for demonstrations and advanced users, but the default app experience should hide model jargon.

## 2. Target Users

The app should be designed as a general seller tool, with small e-commerce sellers as the default first user group.

Primary users:

- Small e-commerce sellers on Taobao, Pinduoduo, Xiaohongshu, Weidian, or similar platforms.
- Individual second-hand sellers on platforms such as Xianyu or Zhuanzhuan.
- Clothing, accessory, and lifestyle sellers who need cleaner product displays and, later, try-on previews.

These users usually do not want to understand GroundingDINO, SAM, Stable Diffusion, masks, or inpainting parameters. They want a simple path from a rough product photo to a usable selling image.

## 3. Core Value Proposition

The app should convert the current technical chain into a task-oriented workflow:

Upload product photos -> choose a selling scenario -> AI extracts the subject -> AI cleans or replaces the background -> user checks the before/after result -> export publishable images and records.

The main promise is not only "AI editing". It is "faster product listing preparation for sellers who do not have a studio, designer, or Photoshop skill".

## 4. App Information Architecture

The first screen should be a seller workbench, not a marketing landing page.

Recommended main navigation:

- Product Background: replace or generate product backgrounds for listing images.
- Batch Listing: process multiple product photos with one template and export the results.
- Second-hand Cleanup: make messy second-hand product photos cleaner while preserving trustworthiness.
- Clothing Try-on: experimental entry for clothing and model display scenarios.
- History and Export: review recent originals, masks, outputs, prompts, and export bundles.
- Expert Mode: expose the existing detection, segmentation, scribble segmentation, full-image mask, and inpainting controls.

The ordinary user path should start from tasks and templates. The expert path can preserve the current model-level workbench.

## 5. Core Workflows

### 5.1 Product Background

The user uploads one product photo, selects a target scenario, and runs AI processing.

Recommended templates:

- White listing background.
- Light gray studio background.
- Premium e-commerce photography background.
- Natural lifestyle background.
- Xiaohongshu-style clean product scene.

The system should reuse the existing detection, segmentation, and inpainting chain. The result view should show before/after comparison, output image, mask preview, and status.

### 5.2 Batch Listing

The user uploads multiple images, selects one background or platform template, and starts a queue.

The system should process images sequentially to protect local GPU memory. The queue should show pending, running, completed, and failed states. Export should produce a local image bundle and a concise processing report.

This workflow should become the main commercial story because it directly addresses sellers who need to prepare many product images.

### 5.3 Second-hand Cleanup

The user uploads a second-hand item photo and chooses a cleanup strength.

The goal is to remove messy backgrounds, reduce visual noise, and improve presentation quality without making the item look unreal. The UI language should emphasize trust, cleanliness, and accurate presentation rather than over-polishing.

### 5.4 Clothing Try-on

This should be treated as an experimental or planned feature in the first App version.

The eventual workflow is: upload a full-body or half-body person photo, upload a clothing image, then generate a try-on preview. This direction is attractive for demonstrations and future business value, but it should not block the first MVP because it requires a more specialized model pipeline and stricter quality evaluation.

### 5.5 History and Export

The app should keep recent processing records, including the original image, output image, mask, task type, prompt/template, processing status, and export path.

This makes the app feel like a real workbench instead of a one-shot demo. It also supports project demonstration, commercial reporting, and future listing-management features.

### 5.6 Expert Mode

Expert Mode should preserve the current model workflow:

- Text-guided detection.
- Object segmentation.
- Scribble segmentation.
- Automatic recognition.
- Full-image mask generation.
- Background inpainting.
- Before/after comparison.
- Batch queue and export.

This mode is useful for technical demonstrations, debugging, and advanced control, but it should not be the default first impression for ordinary sellers.

## 6. MVP Scope

The first app-like MVP should include:

- A task-oriented seller workbench shell.
- Product background replacement as the default task.
- Batch listing queue built on the current batch processing ability.
- Before/after comparison for quality review.
- Recent history and local export bundle.
- A simplified ordinary mode with templates instead of raw prompts.
- Expert Mode for the current full model controls.

The MVP should not require:

- A full account system.
- Payment, subscription, or cloud collaboration.
- Direct publishing to e-commerce platforms.
- Fully production-grade clothing try-on.
- Complex multi-user asset management.

These can be future commercial features after the core image workflow is stable.

## 7. Desktop App Strategy

The recommended app form is web app first, desktop shell second.

Phase 1 should productize the current Gradio web app into a clearer seller workbench. This keeps development close to the current codebase and avoids spending early effort on packaging.

Phase 2 can wrap the local web app in a desktop shell:

- Electron is the quickest route and has the most mature packaging ecosystem.
- Tauri is lighter and more elegant long term, but it may require more setup work.
- Python WebView is simple, but usually feels less polished for a product-facing desktop app.

The recommended path is to keep Gradio or a web frontend as the UI surface first, then choose Electron for the first desktop prototype if speed matters.

## 8. Current Technical Reuse

The current project already provides the most important technical foundation:

- GroundingDINO for text-guided object detection.
- Segment Anything for masks and subject extraction.
- Stable Diffusion inpainting for background repair or replacement.
- BLIP-based automatic recognition.
- Chinese prompt translation helpers.
- Before/after comparison.
- Batch queue processing.
- Local output archiving.
- Commercial report export.
- Regression tests and health checks.

The main product work is therefore not inventing a new model pipeline. It is reorganizing the existing capabilities into seller-centered tasks, templates, history, and export flows.

## 9. Demo and Defense Storyline

For course, competition, or defense presentation, the story should be:

1. Small sellers often lack studios, designers, and image-editing skills.
2. Ordinary product photos have messy backgrounds and inconsistent visual quality.
3. VisionCraft Seller Studio uses multimodal AI to identify the product, segment it, repair or replace the background, and generate publishable outputs.
4. Users can process one image or a batch of images.
5. Before/after comparison and local export make the result auditable.
6. The same technical base can expand to second-hand cleanup and clothing try-on.

This story connects technical depth with a concrete user scenario.

## 10. Future Roadmap

Recommended roadmap:

1. Seller workbench MVP: task navigation, product background templates, batch queue, history, export.
2. Platform presets: Taobao main image, Xiaohongshu cover, Pinduoduo product image, square and vertical formats.
3. Better quality control: mask correction, retry variants, output scoring, manual keep/discard choices.
4. Second-hand cleanup presets: light cleanup, background simplification, trust-preserving enhancement.
5. Clothing try-on prototype: person image plus clothing image, treated as a high-value experimental feature.
6. Desktop packaging: local launcher, bundled configuration checks, simplified startup.
7. Commercial version: saved brand templates, store presets, cloud acceleration, team history, and direct platform export.

## 11. Success Criteria

The product direction is successful when a new user can understand the app without knowing the model stack, finish a product-image task in one obvious flow, compare the result with the original, and export usable assets.

For the project team, success means the app can be explained both as a practical seller tool and as a multimodal AI system with detection, segmentation, generation, batch processing, and local workflow management.
