# SleekCompress - Professional Video Compression Tool

A professional, batch-processing video compression tool built with Node.js, Socket.io, and FFmpeg.

## Features
- **Batch Compression**: Process up to 10 videos sequentially in a single batch.
- **Download All**: Automatically creates a ZIP archive of all compressed videos once the batch is complete.
- **Asynchronous Job Queue**: Background processing ensures your browser remains responsive.
- **Real-time Status**: Socket.io integration provides live progress bars and status updates for each file.
- **Visually Lossless**: Optimized H.264 encoding for 60-70% size reduction.
- **Automatic Downloads**: Maintain original filenames with direct download links.

## How to Run
1. Ensure you have [Node.js](https://nodejs.org/) installed.
2. Open your terminal in this directory.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Open the provided local URL in your browser.

## Important Note
This tool uses `SharedArrayBuffer`, which requires specific security headers. The included Vite configuration handles this automatically during development. If you deploy this tool, ensure your server sends the following headers:
- `Cross-Origin-Embedder-Policy: require-corp`
- `Cross-Origin-Opener-Policy: same-origin`

## Technology Stack
- **Frontend**: Vanilla JavaScript + Vite
- **Processing**: FFmpeg.wasm (v0.12)
- **Styling**: Modern CSS with Glassmorphism
