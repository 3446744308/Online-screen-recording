const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const downloadBtn = document.getElementById('downloadBtn');
const replayBtn = document.getElementById('replayBtn');
const previewVideo = document.getElementById('previewVideo');
const placeholderText = document.getElementById('placeholderText');
const timerDiv = document.getElementById('timer');
const timeDisplay = document.getElementById('timeDisplay');

const audioSourceInput = document.getElementById('audioSource');
const videoFormatInput = document.getElementById('videoFormat');
const videoQualityInput = document.getElementById('videoQuality');

const dropdownEls = {
    audioSource: document.querySelector('[data-dd="audioSource"]'),
    videoFormat: document.querySelector('[data-dd="videoFormat"]'),
    videoQuality: document.querySelector('[data-dd="videoQuality"]')
};

let mediaRecorder;
let recordedChunks = [];
let stream;
let startTime;
let timerInterval;
let recordedBlob;
let playbackUrl;

function closeAllDropdowns(except) {
    Object.values(dropdownEls).forEach((dd) => {
        if (!dd) return;
        if (except && dd === except) return;
        dd.classList.remove('open');
    });
}

function setDropdownDisabled(dd, disabled) {
    if (!dd) return;
    dd.classList.toggle('disabled', disabled);
    const input = dd.querySelector('input[type="hidden"]');
    if (input) input.disabled = disabled;
}

function setDropdownValue(dd, value, label) {
    if (!dd) return;
    const input = dd.querySelector('input[type="hidden"]');
    const valueEl = dd.querySelector('[data-dd-value]');
    if (input) input.value = value;
    if (valueEl) valueEl.textContent = label;
    dd.querySelectorAll('.dd-item').forEach((item) => {
        item.classList.toggle('selected', item.dataset.value === value);
    });
}

function initDropdown(dd) {
    if (!dd) return;
    const button = dd.querySelector('[data-dd-button]');
    const menu = dd.querySelector('[data-dd-menu]');

    button.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (dd.classList.contains('disabled')) return;
        const isOpen = dd.classList.contains('open');
        closeAllDropdowns(dd);
        dd.classList.toggle('open', !isOpen);
    });

    menu.addEventListener('click', (e) => {
        const item = e.target.closest('.dd-item');
        if (!item) return;
        e.preventDefault();
        e.stopPropagation();
        if (dd.classList.contains('disabled')) return;
        setDropdownValue(dd, item.dataset.value, item.textContent.trim());
        dd.classList.remove('open');
    });
}

Object.values(dropdownEls).forEach(initDropdown);
document.addEventListener('click', () => closeAllDropdowns());

function getMimeLabel(type) {
    if (type.includes('webm')) {
        if (type.includes('vp9')) return 'WebM (VP9)';
        if (type.includes('h264')) return 'WebM (H.264)';
        return 'WebM (推荐)';
    }
    if (type.includes('mp4')) {
        if (type.includes('mp4a')) return 'MP4 (H.264 + AAC) - 兼容性最好';
        return 'MP4 (可能包含 Opus 音频)';
    }
    if (type.includes('matroska')) return 'MKV';
    return type;
}

// Check supported mime types
function getSupportedMimeTypes() {
    const types = [
        'video/webm',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm;codecs=h264',
        'video/mp4;codecs=avc1,mp4a.40.2', // 尝试标准 MP4 (H.264 + AAC)
        'video/mp4',
        'video/x-matroska'
    ];
    return types.filter(type => MediaRecorder.isTypeSupported(type));
}

// Initialize format dropdown
const supportedTypes = getSupportedMimeTypes();
const videoFormatMenu = dropdownEls.videoFormat?.querySelector('[data-dd-menu]');
if (videoFormatMenu) videoFormatMenu.innerHTML = '';
supportedTypes.forEach(type => {
    const item = document.createElement('div');
    item.className = 'dd-item';
    item.dataset.value = type;
    item.textContent = getMimeLabel(type);
    if (videoFormatMenu) videoFormatMenu.appendChild(item);
});

if (supportedTypes.length === 0) {
    mdui.snackbar({message: '您的浏览器不支持 MediaRecorder API，无法使用此工具。'});
    startBtn.disabled = true;
    setDropdownDisabled(dropdownEls.videoFormat, true);
} else {
    const preferredType = 'video/mp4;codecs=avc1,mp4a.40.2';
    const defaultType = supportedTypes.includes(preferredType) ? preferredType : supportedTypes[0];
    setDropdownValue(dropdownEls.videoFormat, defaultType, getMimeLabel(defaultType));
}

startBtn.addEventListener('click', startRecording);
stopBtn.addEventListener('click', stopRecording);
downloadBtn.addEventListener('click', downloadVideo);
replayBtn.addEventListener('click', replayVideo);

async function startRecording() {
    try {
        if (playbackUrl) {
            URL.revokeObjectURL(playbackUrl);
            playbackUrl = undefined;
        }

        previewVideo.pause();
        previewVideo.srcObject = null;
        previewVideo.removeAttribute('src');
        previewVideo.load();
        previewVideo.controls = false;
        previewVideo.autoplay = true;
        previewVideo.muted = true;
        previewVideo.volume = 1;

        const audioSource = audioSourceInput.value;
        const constraints = {
            video: {
                cursor: "always"
            },
            audio: false
        };

        // Handle Audio Constraints
        let audioStream = null;
        if (audioSource === 'mic' || audioSource === 'mixed') {
            try {
                audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            } catch (err) {
                console.error("Error accessing microphone:", err);
                mdui.snackbar({message: '无法访问麦克风，请检查权限。'});
                return;
            }
        }

        // Get Screen Stream (System audio can be included here)
        // Note: system audio inclusion depends on user selection in the browser prompt
        let displayMediaOptions = {
            video: {
                cursor: "always"
            },
            audio: (audioSource === 'system' || audioSource === 'mixed')
        };
        
        stream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);

        // Mix audio if needed
        if (audioStream && stream.getAudioTracks().length > 0 && audioSource === 'mixed') {
            // Both system audio and mic
            const audioContext = new AudioContext();
            const dest = audioContext.createMediaStreamDestination();
            
            const sysSource = audioContext.createMediaStreamSource(stream);
            const micSource = audioContext.createMediaStreamSource(audioStream);
            
            sysSource.connect(dest);
            micSource.connect(dest);
            
            const mixedTracks = dest.stream.getAudioTracks();
            // Remove original audio track and add mixed one
            stream.removeTrack(stream.getAudioTracks()[0]);
            stream.addTrack(mixedTracks[0]);
            
        } else if (audioStream) {
            // Only mic
             stream.addTrack(audioStream.getAudioTracks()[0]);
        }

        // Handle stream ended (user clicked "Stop sharing" native button)
        stream.getVideoTracks()[0].onended = () => {
            stopRecording();
        };

        previewVideo.srcObject = stream;
        previewVideo.muted = true; // Mute preview to avoid feedback
        placeholderText.style.display = 'none';
        await previewVideo.play().catch(() => {});

        // Options for MediaRecorder
        const mimeType = videoFormatInput.value;
        const quality = videoQualityInput.value;
        let bitsPerSecond;
        if (quality === 'high') bitsPerSecond = 8000000; // 8 Mbps
        if (quality === 'low') bitsPerSecond = 1000000; // 1 Mbps
        
        const options = { mimeType };
        if (bitsPerSecond) options.bitsPerSecond = bitsPerSecond;

        mediaRecorder = new MediaRecorder(stream, options);

        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                recordedChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = () => {
            // Create Blob
            recordedBlob = new Blob(recordedChunks, { type: mimeType });
            recordedChunks = [];
            
            // Enable buttons
            downloadBtn.disabled = false;
            replayBtn.disabled = false;
            
            // Show recorded video in preview (instead of live stream)
            previewVideo.srcObject = null;
            playbackUrl = URL.createObjectURL(recordedBlob);
            previewVideo.src = playbackUrl;
            previewVideo.controls = true;
            previewVideo.autoplay = false;
            previewVideo.muted = false;
            previewVideo.volume = 1;
            
            // Stop all tracks
            if (stream) {
                stream.getTracks().forEach(track => track.stop());
            }
            if (audioStream) {
                audioStream.getTracks().forEach(track => track.stop());
            }
        };

        mediaRecorder.start();
        startTime = Date.now();
        startTimer();

        // UI Updates
        startBtn.disabled = true;
        stopBtn.disabled = false;
        downloadBtn.disabled = true;
        replayBtn.disabled = true;
        setDropdownDisabled(dropdownEls.audioSource, true);
        setDropdownDisabled(dropdownEls.videoFormat, true);
        setDropdownDisabled(dropdownEls.videoQuality, true);
        
        timerDiv.classList.add('recording');
        mdui.snackbar({message: '开始录制...'});

    } catch (err) {
        console.error("Error: " + err);
        placeholderText.style.display = '';
        if (err.name === 'NotAllowedError') {
             mdui.snackbar({message: '您取消了录制授权。'});
        } else {
             mdui.snackbar({message: '无法开始录制: ' + err.message});
        }
    }
}

function stopRecording() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
        stopTimer();
        
        // UI Updates
        startBtn.disabled = false;
        stopBtn.disabled = true;
        setDropdownDisabled(dropdownEls.audioSource, false);
        setDropdownDisabled(dropdownEls.videoFormat, false);
        setDropdownDisabled(dropdownEls.videoQuality, false);
        
        timerDiv.classList.remove('recording');
        mdui.snackbar({message: '录制已完成'});
    }
}

function downloadVideo() {
    if (!recordedBlob) return;
    
    const url = URL.createObjectURL(recordedBlob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    
    // Determine extension
    let ext = 'webm';
    const type = recordedBlob.type;
    if (type.includes('mp4')) ext = 'mp4';
    if (type.includes('matroska')) ext = 'mkv';
    
    const now = new Date();
    const timestamp = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}${String(now.getSeconds()).padStart(2,'0')}`;
    
    a.download = `recording_${timestamp}.${ext}`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
}

function replayVideo() {
    if (previewVideo.src) {
        previewVideo.muted = false;
        previewVideo.volume = 1;
        previewVideo.play();
    }
}

function startTimer() {
    timerInterval = setInterval(() => {
        const diff = Date.now() - startTime;
        const date = new Date(diff);
        const str = date.toISOString().substr(11, 8);
        timeDisplay.textContent = str;
    }, 1000);
}

function stopTimer() {
    clearInterval(timerInterval);
    timeDisplay.textContent = "00:00:00";
}
