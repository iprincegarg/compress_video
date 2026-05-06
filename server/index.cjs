const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');
const cors = require('cors');
const AdmZip = require('adm-zip');

ffmpeg.setFfmpegPath(ffmpegStatic);

const app = express();
app.use(cors());
// Serve static files from the Vite build directory
app.use(express.static(path.join(__dirname, '../dist')));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

const uploadsDir = path.join(__dirname, '../uploads');
const compressedDir = path.join(__dirname, '../compressed');
const zipsDir = path.join(__dirname, '../zips');

const upload = multer({ dest: uploadsDir });

// Ensure directories exist
[uploadsDir, compressedDir, zipsDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    console.log(`Creating directory: ${dir}`);
    fs.mkdirSync(dir, { recursive: true });
  }
});

console.log(`Server environment initialized. Uploads: ${uploadsDir}`);

// Job & Batch Management
const queue = [];
const batches = new Map();
let isProcessing = false;

async function processQueue() {
  if (isProcessing || queue.length === 0) return;

  isProcessing = true;
  const job = queue.shift();
  const { id, batchId, inputPath, outputPath, originalName, crf } = job;

  console.log(`Processing job ${id} (Batch: ${batchId}): ${originalName}`);
  io.emit('job-status', { id, batchId, status: 'processing' });

  ffmpeg(inputPath)
    .outputOptions([
      '-c:v libx264',
      `-crf ${crf}`,
      '-preset veryfast',
      '-c:a aac',
      '-b:a 128k'
    ])
    .on('progress', (progress) => {
      io.emit('job-progress', { id, batchId, progress: progress.percent || 0 });
    })
    .on('end', () => {
      const originalStats = fs.statSync(inputPath);
      const compressedStats = fs.statSync(outputPath);

      console.log(`Completed job ${id}`);
      io.emit('job-status', {
        id,
        batchId,
        status: 'completed',
        originalSize: originalStats.size,
        compressedSize: compressedStats.size,
        downloadUrl: `/download/${id}`
      });

      try { fs.unlinkSync(inputPath); } catch (e) { }

      checkBatchCompletion(batchId);

      isProcessing = false;
      processQueue();
    })
    .on('error', (err) => {
      console.error(`Error in job ${id}:`, err.message);
      io.emit('job-status', { id, batchId, status: 'error', error: err.message });

      checkBatchCompletion(batchId);

      isProcessing = false;
      processQueue();
    })
    .save(outputPath);
}

function checkBatchCompletion(batchId) {
  const batch = batches.get(batchId);
  if (!batch) return;

  const allDone = batch.jobs.every(jobId => {
    // We'd need to track job statuses globally or check file existence
    // For simplicity, let's just check if this was the last job assigned to the batch
    // Actually, let's track status in the batch object
    return batch.statuses[jobId] === 'completed' || batch.statuses[jobId] === 'error';
  });

  // Since we are processing sequentially, we can just track how many are left
  batch.remaining--;

  if (batch.remaining === 0) {
    createBatchZip(batchId);
    scheduleBatchDeletion(batchId);
  }
}

function scheduleBatchDeletion(batchId) {
  const EXPIRY_TIME = 120000; // 120 seconds
  const expiresAt = Date.now() + EXPIRY_TIME;
  
  io.emit('batch-expiry', { batchId, expiresAt });

  setTimeout(() => {
    const batch = batches.get(batchId);
    if (!batch) return;

    console.log(`Cleaning up batch ${batchId}...`);

    // Delete individual compressed files
    batch.jobs.forEach(jobId => {
      const files = fs.readdirSync(compressedDir);
      const file = files.find(f => f.startsWith(jobId));
      if (file) {
        try { fs.unlinkSync(path.join(compressedDir, file)); } catch (e) {}
      }
    });

    // Delete the ZIP file
    const zipPath = path.join(zipsDir, `batch-${batchId}.zip`);
    if (fs.existsSync(zipPath)) {
      try { fs.unlinkSync(zipPath); } catch (e) {}
    }

    batches.delete(batchId);
    io.emit('batch-deleted', { batchId });
  }, EXPIRY_TIME);
}

function createBatchZip(batchId) {
  const batch = batches.get(batchId);
  console.log(`Creating ZIP for batch ${batchId}...`);

  const zip = new AdmZip();
  let addedCount = 0;

  batch.jobs.forEach(jobId => {
    const files = fs.readdirSync(compressedDir);
    const file = files.find(f => f.startsWith(jobId));
    if (file) {
      const originalName = file.split('-').slice(1).join('-');
      zip.addLocalFile(path.join(compressedDir, file), '', originalName);
      addedCount++;
    }
  });

  if (addedCount > 0) {
    const zipName = `batch-${batchId}.zip`;
    const zipPath = path.join(zipsDir, zipName);
    zip.writeZip(zipPath);
    io.emit('batch-ready', { batchId, downloadUrl: `/download-all/${batchId}` });
  }
}

app.get('/ping', (req, res) => {
  res.json({ status: 'pong', time: new Date().toISOString() });
});

app.post('/upload', upload.array('videos', 10), (req, res) => {
  const { crf } = req.body;
  const batchId = Date.now().toString();

  const jobs = req.files.map(file => {
    const id = file.filename;
    const outputPath = path.join(compressedDir, `${id}-${file.originalname}`);
    const job = {
      id,
      batchId,
      inputPath: file.path,
      outputPath,
      originalName: file.originalname,
      crf: crf || 26
    };
    queue.push(job);
    return id;
  });

  batches.set(batchId, {
    jobs,
    remaining: jobs.length,
    statuses: {} // Optional: track individual statuses if needed
  });

  res.json({ batchId, jobs: req.files.map(f => ({ id: f.filename, name: f.originalname })) });
  processQueue();
});

app.get('/download/:id', (req, res) => {
  const id = req.params.id;
  const files = fs.readdirSync(compressedDir);
  const file = files.find(f => f.startsWith(id));
  if (file) {
    const originalName = file.split('-').slice(1).join('-');
    res.download(path.join(compressedDir, file), originalName);
  } else {
    res.status(404).send('File not found');
  }
});

app.get('/download-all/:batchId', (req, res) => {
  const zipPath = path.join(zipsDir, `batch-${req.params.batchId}.zip`);
  if (fs.existsSync(zipPath)) {
    res.download(zipPath, `compressed_videos_${req.params.batchId}.zip`);
  } else {
    res.status(404).send('Zip not found');
  }
});

// Fallback for SPA routing
app.use((req, res) => {
  res.sendFile(path.join(__dirname, '../dist/index.html'));
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
