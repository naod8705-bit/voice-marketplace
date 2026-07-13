(async function () {
  const slug = window.location.pathname.replace('/', '').toLowerCase();
  let recordedBlob = null, recordedDuration = 0;

  const els = {
    liveDot: document.getElementById('live-dot'),
    liveLabel: document.getElementById('live-label'),
    slug: document.getElementById('creator-slug'),
    name: document.getElementById('creator-name'),
    balance: document.getElementById('balance-pill'),
    recordBtn: document.getElementById('record-btn'),
    waveform: document.getElementById('waveform'),
    timer: document.getElementById('timer'),
    previewRow: document.getElementById('preview-row'),
    previewAudio: document.getElementById('preview-audio'),
    rerecordBtn: document.getElementById('rerecord-btn'),
    submitCard: document.getElementById('submit-card'),
    viewerName: document.getElementById('viewer-name'),
    bidAmount: document.getElementById('bid-amount'),
    topBid: document.getElementById('top-bid'),
    sendBtn: document.getElementById('send-btn'),
    submitError: document.getElementById('submit-error'),
    queueList: document.getElementById('queue-list')
  };

  els.slug.textContent = '@' + slug;

  async function refreshBalance() {
    const w = await Wallet.balance();
    els.balance.textContent = `${w.balanceCredits ?? 0} credits`;
    return w.balanceCredits ?? 0;
  }

  function renderQueue(queue) {
    if (!queue.length) {
      els.queueList.innerHTML = '<div class="empty-state">No one in the queue yet — be the first.</div>';
      els.topBid.textContent = '0';
      return;
    }
    els.topBid.textContent = queue[0].bidCredits;
    els.queueList.innerHTML = queue
      .slice(0, 8)
      .map(
        (m) => `
        <div class="queue-row">
          <div class="position-badge">${m.position}</div>
          <div style="flex:1;">
            <div style="font-size:13.5px;">Voice message · ${m.durationSeconds.toFixed(1)}s</div>
          </div>
          <div class="bid-tag">${m.bidCredits} cr</div>
        </div>`
      )
      .join('');
  }

  async function refreshQueue() {
    const res = await fetch(`/api/voice/queue/${slug}`);
    if (!res.ok) return;
    const data = await res.json();
    renderQueue(data.queue);
  }

  async function init() {
    const meRes = await fetch(`/api/creators/by-slug/${slug}`);
    if (!meRes.ok) {
      els.name.textContent = 'Creator not found';
      return;
    }
    const creator = await meRes.json();
    els.name.textContent = creator.displayName;
    els.liveDot.classList.toggle('live', creator.isLive);
    els.liveLabel.textContent = creator.isLive ? 'live now' : 'offline';

    await Wallet.ensure();
    await refreshBalance();
    await refreshQueue();

    const socket = io();
    socket.emit('join:viewer', { slug });
    socket.on('queue:public-update', (data) => renderQueue(data.queue));
    socket.on('creator:status', (data) => {
      els.liveDot.classList.toggle('live', data.isLive);
      els.liveLabel.textContent = data.isLive ? 'live now' : 'offline';
    });
  }

  // --- Recording controls (press and hold) ---
  let pressTimer = null, isRecording = false;

  async function beginRecording() {
    if (isRecording) return;
    try {
      isRecording = true;
      els.recordBtn.textContent = 'Recording… release to stop';
      els.waveform.classList.add('active');
      await VoiceRecorder.start();
    } catch (err) {
      isRecording = false;
      els.recordBtn.textContent = 'Microphone access needed — tap to allow';
    }
  }

  function endRecording() {
    if (!isRecording) return;
    isRecording = false;
    els.waveform.classList.remove('active');
    VoiceRecorder.stop();
  }

  VoiceRecorder.setHandlers({
    tick: (elapsed) => { els.timer.textContent = `${elapsed.toFixed(1)}s`; },
    stopped: (blob, duration) => {
      recordedBlob = blob;
      recordedDuration = duration;
      els.recordBtn.textContent = 'Hold to record';
      els.previewRow.style.display = 'block';
      els.submitCard.style.display = 'block';
      els.previewAudio.src = URL.createObjectURL(blob);
    }
  });

  ['mousedown', 'touchstart'].forEach((evt) => els.recordBtn.addEventListener(evt, (e) => { e.preventDefault(); beginRecording(); }));
  ['mouseup', 'mouseleave', 'touchend', 'touchcancel'].forEach((evt) => els.recordBtn.addEventListener(evt, endRecording));

  els.rerecordBtn.addEventListener('click', () => {
    recordedBlob = null;
    els.previewRow.style.display = 'none';
    els.submitCard.style.display = 'none';
    els.timer.textContent = '0.0s';
  });

  els.sendBtn.addEventListener('click', async () => {
    els.submitError.textContent = '';
    const name = els.viewerName.value.trim();
    const bid = Math.floor(Number(els.bidAmount.value));
    if (!name) return (els.submitError.textContent = 'Enter your name so the creator knows who to thank.');
    if (!Number.isFinite(bid) || bid <= 0) return (els.submitError.textContent = 'Enter a bid of at least 1 credit.');
    if (!recordedBlob) return (els.submitError.textContent = 'Record a voice message first.');

    els.sendBtn.disabled = true;
    els.sendBtn.textContent = 'Sending…';
    try {
      const form = new FormData();
      form.append('audio', recordedBlob, 'voice.webm');
      form.append('deviceId', Wallet.getDeviceId());
      form.append('viewerName', name);
      form.append('bidCredits', String(bid));
      form.append('durationSeconds', String(recordedDuration));

      const res = await fetch(`/api/voice/${slug}/submit`, { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send your voice message');

      els.submitError.style.color = 'var(--signal)';
      els.submitError.textContent = `Sent! You're #${data.position} in the queue.`;
      recordedBlob = null;
      els.previewRow.style.display = 'none';
      els.timer.textContent = '0.0s';
      await refreshBalance();
    } catch (err) {
      els.submitError.style.color = 'var(--danger)';
      els.submitError.textContent = err.message;
    } finally {
      els.sendBtn.disabled = false;
      els.sendBtn.textContent = 'Send voice message';
    }
  });

  document.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await Wallet.addDemoCredits(Number(btn.dataset.add));
      await refreshBalance();
    });
  });

  init();
})();
