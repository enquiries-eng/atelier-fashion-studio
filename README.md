# Atelier

Turn a flat sketch and a photo of your fabric into a photorealistic fitting on a model, in real UK, US and EU clothing sizes. Runs in the browser with nothing to install, and as an Android app.

**Open the app:** https://enquiries-eng.github.io/atelier-fashion-studio/

## What it does

- **Sketch in, photo out.** Photograph or upload a sketch. Atelier writes a detailed brief and an image AI produces a full-length, photorealistic photo of a model wearing that design.
- **Sketches from several angles.** Add a front sketch, plus back, three-quarter and side sketches if you have them, using the tabs above the sketch. The AI reads them together as one design. Each photo follows the sketch that matches its camera angle, and uses the others for details that wrap round. Each sketch can have its own fabric markings.
- **The AI reads your sketch first.** It studies the drawing and lists every detail it can see: neckline, bodice, bows, ruffles, trims, beading, closures, layers and hem. The list appears under the sketch as *What the AI sees*. Correct, add or remove lines before rendering; every line becomes a requirement in the photo brief.
- **Each photo is checked against the sketch.** After a render, the AI compares the photo with the sketch and the checklist, marking each detail present, missing or hidden from that angle, and flagging anything added. If details are missing it redoes the photo once, stressing what was left out, and keeps the better result. The check report is shown on each render.
- **Real sizes.** Pick Woman or Man, then a size on the tape measure in UK, US or EU sizing (women's UK 6–24 / US 2–20 / EU 34–52; men's chest 34–52 in, XS–3XL). Each size becomes body measurements: bust or chest, waist, hips and height (petite, regular or tall). These are given to the AI so the figure matches the size.
- **Compare sizes.** Turn on *Compare sizes*, tap up to four sizes, and render them together. Later sizes reuse the first model's face so only the body changes.
- **Several fabrics, at true scale.** Add up to five fabrics (A to E). Each has a photo or a colour, a fabric type (cotton, linen, silk satin, chiffon, jersey, crepe, wool, denim or velvet), and a note of what it is used for. For a photo, enter how wide the photographed area is so the print keeps its real size. Fabric A is the main fabric.
- **Mark where each fabric goes.** *Mark fabrics on the sketch* opens a paint tool. Choose a fabric and paint over the darts, panels, trims or facings made from it; unpainted areas are fabric A. The marked sketch is sent with every render and each contrast fabric is checked in every photo.
- **Same model every time.** Open any render and choose *Use this model* to keep that person for future renders.
- **Views and settings.** Front, three-quarter, side, back or walking; grey or white studio, street or runway; model age, skin tone and hair.
- **3D drape check.** A matte mannequin with a live cloth simulation follows the chosen size, height, fabric photo and garment shape. It's a quick check between photos, not the final look.
- **Renders kept on the device.** A contact sheet of up to 60 renders, with size comparisons grouped. Download or share each one, and read the exact brief that was sent.

## Connect an AI service

Photos are made, and sketches read, by your own account with one of these. Choose **Connect AI**, pick the service and paste your key. **Test connection** checks the key and reading model.

- **Google Gemini:** create a key at Google AI Studio (aistudio.google.com → Get API key). Photos use `gemini-nano-banana-2.1`; sketch reading and checks use `gemini-3.8-flash`. Both can be changed in settings.
- **fal.ai:** create a key in the fal.ai dashboard. Photos use `fal-ai/gemini-25-flash-image/edit`; reading and checks use `openrouter/router/vision` with `google/gemini-3.8-flash` (if a model is retired, the app tries the next one and remembers it).

- **Another service (OpenAI-compatible):** for a provider you already pay for, including regional services. Enter the service name, base address (for example `https://api.example.com/v1`), API key, a photo model and a reading model. Choose how it makes photos: *chat with image output* (OpenRouter style, `/chat/completions` with image output) or *image edits endpoint* (OpenAI style, `/images/edits`). Presets fill in OpenAI and OpenRouter. Under Advanced you can change the header the key is sent in (for example `api-key`). Some services block requests from websites; the Android app sends requests natively and is not affected.

The provider charges you directly, typically a few pence per image depending on the model. The key is stored only on your device. When you render, your sketch, fabric photo, any saved model image and the brief are sent to that provider.

## Limits

- Photos come from a generative AI. They show how the design is likely to look on that body, not a measured fit. Results vary between attempts; render again or add notes if a detail is missed.
- Size charts are typical UK high-street body measurements; individual brands differ by a few centimetres.
- The 3D view shows fabric A only.
- The 3D view offers six basic shapes (ball gown, A-line dress, column dress, skirt, T-shirt, trousers), chosen from the words in "What is it?" or the traced sketch outline. Trousers and T-shirts are on the male figure, gowns, dresses and skirts on the female figure. Shaded illustrations, or sketches showing several views, usually cannot be traced; type the garment name instead. It does not model seams or construction.
- Renders stay in this browser's storage until you delete them. Clearing site data removes them, so download the ones you want to keep.

## Build

Node.js 22 or later.

```sh
npm ci
npm test
npm run build      # writes dist/ (Android) and docs/ (GitHub Pages)
npm run android:sync
npm run android:open
```

GitHub Actions runs the tests on each push to `main`, publishes the built `docs/` folder to the `gh-pages` branch (served by GitHub Pages), and builds a debug APK (artifact `atelier-android`, kept 30 days). Commit the rebuilt `docs/` with your changes.

The Android app is a Capacitor wrapper (`com.enquiries.atelier`) using the same interface, the phone camera for sketches and fabrics, native sharing, and native HTTP for AI requests.

## Structure

- `src/sizes.js`: UK/US/EU size charts and measurements.
- `src/brief.js`: the photo brief: body, sketch, fabric scale, drape, pose and setting.
- `src/ai.js`: Google Gemini and fal.ai requests (images and image reading) and error handling.
- `src/spec.js`: reading a sketch into a checklist and checking renders against it.
- `src/app.js`: the studio interface, renders and settings.
- `src/engine/`: 3D mannequin, cloth simulation and sketch tracing (adapted from Drape Studio).
- `tests/`: sizes, briefs, AI responses, cloth stability and sketch tracing.

## Licences

Three.js and Capacitor are MIT licensed. Archivo is under the SIL Open Font License (`public/licenses/Archivo-OFL.txt`). The mannequin mesh derives from MakeHuman CC0 assets (`public/licenses/MakeHuman-CC0.txt`).
