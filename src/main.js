import { io } from 'socket.io-client';

const API_BASE = window.location.hostname === 'localhost' ? 'http://localhost:3001' : window.location.origin;
const socket = io(API_BASE, {
  path: '/socket.io',
  transports: ['polling', 'websocket']
});

const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const compressBtn = document.getElementById('compress-btn');
const qualitySlider = document.getElementById('quality-slider');
const qualityVal = document.getElementById('quality-val');
const jobList = document.getElementById('job-list');
const btnText = document.getElementById('btn-text');
const downloadAllContainer = document.getElementById('download-all-container');
const downloadAllBtn = document.getElementById('download-all-btn');
const timerVal = document.getElementById('timer-val');
const expiryTimer = document.getElementById('expiry-timer');

let selectedFiles = [];
let currentBatchId = null;

// Quality labels
const qualityLabels = {
  18: 'Lossless (Massive Size)',
  21: 'High Quality',
  23: 'Balanced',
  26: 'Optimized (60-70% reduction)',
  29: 'Small Size',
  32: 'Maximum Compression'
};

qualitySlider.addEventListener('input', (e) => {
  const val = parseInt(e.target.value);
  let label = 'Optimized';
  if (val <= 19) label = qualityLabels[18];
  else if (val <= 21) label = qualityLabels[21];
  else if (val <= 24) label = qualityLabels[23];
  else if (val <= 27) label = qualityLabels[26];
  else if (val <= 30) label = qualityLabels[29];
  else label = qualityLabels[32];
  qualityVal.textContent = label;
});

const formatSize = (bytes) => {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const handleFiles = (files) => {
  selectedFiles = Array.from(files).filter(file => file.type.startsWith('video/')).slice(0, 10);
  if (selectedFiles.length === 0) {
    alert('Please select valid video files.');
    return;
  }
  
  jobList.innerHTML = '';
  downloadAllContainer.style.display = 'none';
  selectedFiles.forEach((file, index) => {
    const jobItem = document.createElement('div');
    jobItem.className = 'job-item';
    jobItem.id = `job-pending-${index}`;
    jobItem.innerHTML = `
      <div class="job-header">
        <span class="job-name">${file.name}</span>
        <span class="job-status-badge">Ready</span>
      </div>
      <div class="job-footer">
        <span>${formatSize(file.size)}</span>
      </div>
    `;
    jobList.appendChild(jobItem);
  });
  
  compressBtn.disabled = false;
};

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});
dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  handleFiles(e.dataTransfer.files);
});

fileInput.addEventListener('change', (e) => {
  handleFiles(e.target.files);
});

compressBtn.addEventListener('click', async () => {
  if (selectedFiles.length === 0) return;

  compressBtn.disabled = true;
  btnText.textContent = 'Uploading & Queuing...';
  downloadAllContainer.style.display = 'none';

  const formData = new FormData();
  selectedFiles.forEach(file => formData.append('videos', file));
  formData.append('crf', qualitySlider.value);

  try {
    const response = await fetch(`${API_BASE}/upload`, {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Server returned ${response.status}: ${errorText}`);
    }

    const data = await response.json();
    currentBatchId = data.batchId;
    
    // Clear and build the real job list from IDs
    jobList.innerHTML = '';
    data.jobs.forEach(job => {
      const jobItem = document.createElement('div');
      jobItem.className = 'job-item';
      jobItem.id = `job-${job.id}`;
      jobItem.innerHTML = `
        <div class="job-header">
          <span class="job-name">${job.name}</span>
          <span class="job-status-badge queued" id="status-${job.id}">Queued</span>
        </div>
        <div class="job-progress-container">
          <div class="job-progress-fill" id="progress-${job.id}"></div>
        </div>
        <div class="job-footer">
          <span id="info-${job.id}">Waiting in queue...</span>
          <a href="#" class="download-link" id="download-${job.id}">Download</a>
        </div>
      `;
      jobList.appendChild(jobItem);
    });
    
    btnText.textContent = 'Batch in Progress';
  } catch (error) {
    console.error('Upload Error:', error);
    alert(`Upload failed: ${error.message}\n\nThis usually means the Node.js backend is not reachable or is returning a 404. Check if the Node.js application is "Enabled" in your Plesk dashboard and that the "Application Startup File" is set to "server/index.cjs" or the new "app.js" bridge.`);
    compressBtn.disabled = false;
    btnText.textContent = 'Retry Batch Compression';
  }
});

// Socket Listeners
socket.on('job-status', (data) => {
  const statusEl = document.getElementById(`status-${data.id}`);
  const infoEl = document.getElementById(`info-${data.id}`);
  const downloadLink = document.getElementById(`download-${data.id}`);
  
  if (!statusEl) return;

  statusEl.textContent = data.status;
  statusEl.className = `job-status-badge ${data.status}`;

  if (data.status === 'processing') {
    infoEl.textContent = 'Compressing...';
  } else if (data.status === 'completed') {
    const saved = Math.round((1 - data.compressedSize / data.originalSize) * 100);
    infoEl.textContent = `Reduced by ${saved}% (${formatSize(data.originalSize)} → ${formatSize(data.compressedSize)})`;
    downloadLink.href = data.downloadUrl;
    downloadLink.classList.add('visible');
    
    // Check if all jobs in view are completed to reset UI
    const activeJobs = document.querySelectorAll('.job-status-badge:not(.completed):not(.error)');
    if (activeJobs.length === 0) {
      compressBtn.disabled = false;
      btnText.textContent = 'Start New Batch';
    }
  } else if (data.status === 'error') {
    infoEl.textContent = `Error: ${data.error}`;
  }
});

socket.on('job-progress', (data) => {
  const progressEl = document.getElementById(`progress-${data.id}`);
  if (progressEl) {
    progressEl.style.width = `${data.progress}%`;
  }
});

socket.on('batch-ready', (data) => {
  if (data.batchId === currentBatchId) {
    downloadAllBtn.onclick = () => {
      window.location.href = data.downloadUrl;
    };
    downloadAllContainer.style.display = 'block';
  }
});

let countdownInterval = null;

socket.on('batch-expiry', (data) => {
  if (data.batchId !== currentBatchId) return;
  
  if (countdownInterval) clearInterval(countdownInterval);
  
  const updateTimer = () => {
    const now = Date.now();
    const remaining = Math.max(0, Math.round((data.expiresAt - now) / 1000));
    timerVal.textContent = remaining;
    
    if (remaining <= 0) {
      clearInterval(countdownInterval);
    }
  };
  
  updateTimer();
  countdownInterval = setInterval(updateTimer, 1000);
});

socket.on('batch-deleted', (data) => {
  if (data.batchId === currentBatchId) {
    downloadAllContainer.style.display = 'none';
    if (countdownInterval) clearInterval(countdownInterval);
    alert('Files have been deleted from the server for privacy.');
    jobList.innerHTML = '';
    compressBtn.disabled = true;
    btnText.textContent = 'Start New Batch';
  }
});
