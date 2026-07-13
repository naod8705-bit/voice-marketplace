(async function () {
  const token = localStorage.getItem('creator_token');
  if (!token) return (window.location.href = '/login');

  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  let creator = null;
  let autoPlayInFlight = false;

  const els = {
    liveDot: document.getElementById('live-dot'),
    liveText: document.getElementById('live-text'),
    linkPreview: document.getElementById('link-preview'),
    name: document.getElementById('creator-name'),
    copyBtn: document.getElementById('copy-link'),
    earnings: document.getElementById('earnings-value'),
    queueCount: document.getElementById('queue-count'),
    liveSwitch: document.getElementById('live-switch'),
    autoSwitch: document.getElementById('auto-switch'),
    nowPlayingCard: document.getElementById('now-playing-card'),
    nowPlayingName: document.getElementById('now-playing-name'),
    nowPlayingAudio: document.getElementById('now-playing-audio'),
    queueList: document.getElementById('queue-list')
  };

  async function loadMe() {
    const res = await fetch('/api/creators/me', { headers: authHeaders });
    if (!res.ok) return (window.location.href = '/login');
    const data = await res.json();
    creator = data.creator;
    renderMe();
  }

  function renderMe() {
    els.name.textContent = creator.displayName;
    els.linkPreview.textContent = `${window.location.host}/${creator.slug}`;
    els.earnings.textContent = creator.balanceCredits;
    els.liveDot.classList.toggle('live', creator.isLive);
    els.liveText.textContent = creator.isLive ? 'live now' : 'offline';
    els.liveSwitch.classList.toggle('on', creator.isLive);
    els.autoSwitch.classList.toggle('on', creator.autoPlay);
  }

  els.copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(`${window.location.origin}/${creator.slug}`);
    els.copyBtn.textContent = 'Copied!';
    setTimeout(() => (els.copyBtn.textContent = 'Copy link'), 1500);
  });

  async function patchMe(body) {
    const res = await fetch('/api/creators/me', { method: 'PATCH', headers: authHeaders, body: JSON.stringify(body) });
    const data = await res.json();
    creator = data.creator;
    renderMe();
  }

  els.liveSwitch.addEventListener('click', () => patchMe({ isLive: !creator.isLive }));
  els.autoSwitch.addEventListener('click', () => patchMe({ autoPlay: !creator.autoPlay }).then(maybeAutoAdvance));

  let currentQueue = [];

  function renderQueue(queue) {
    currentQueue = queue;
    els.queueCount.textContent = queue.length;
    if (!queue.length) {
      els.queueList.innerHTML = '<div class="empty-state">No voice messages yet. Share your link while you\'re live.</div>';
      return;
    }
    els.queueList.innerHTML = queue
      .map(
        (m, i) => `
      <div class="queue-row" style="align-items:flex-start;">
        <div class="position-badge">${i + 1}</div>
        <div style="flex:1;">
          <div style="font-weight:600; font-size:14.5px;">${escapeHtml(m.viewer_name)}</div>
          <div class="hint">${Number(m.duration_seconds).toFixed(1)}s clip</div>
          <div style="display:flex; gap:8px; margin-top:8px;">
            <button class="btn-primary btn-sm" data-play="${m.id}">Play</button>
            <button class="btn-ghost btn-sm" data-skip="${m.id}">Skip</button>
            <button class="btn-danger btn-sm" data-block="${m.id}">Block</button>
          </div>
        </div>
        <div class="bid-tag">${m.bid_credits} cr</div>
      </div>`
      )
      .join('');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function refreshQueue() {
    const res = await fetch('/api/creators/me/queue', { headers: authHeaders });
    if (!res.ok) return;
    const data = await res.json();
    renderQueue(data.queue);
  }

  async function playMessage(id) {
    const res = await fetch(`/api/voice/${id}/play`, { method: 'POST', headers: authHeaders });
    const data = await res.json();
    if (!res.ok) return alert(data.error || 'Could not play message');
    const msg = currentQueue.find((m) => m.id === id);
    els.nowPlayingCard.style.display = 'block';
    els.nowPlayingName.textContent = msg ? `${msg.viewer_name} · ${msg.bid_credits} credits` : 'Playing…';
    els.nowPlayingAudio.src = data.audioUrl;
    els.nowPlayingAudio.play().catch(() => {});
  }

  async function skipMessage(id) {
    await fetch(`/api/voice/${id}/skip`, { method: 'POST', headers: authHeaders });
  }

  async function blockMessage(id) {
    if (!confirm('Block this viewer from sending you future messages?')) return;
    await fetch(`/api/voice/${id}/block`, { method: 'POST', headers: authHeaders });
  }

  els.queueList.addEventListener('click', (e) => {
    const playId = e.target.dataset.play;
    const skipId = e.target.dataset.skip;
    const blockId = e.target.dataset.block;
    if (playId) playMessage(Number(playId));
    if (skipId) skipMessage(Number(skipId));
    if (blockId) blockMessage(Number(blockId));
  });

  els.nowPlayingAudio.addEventListener('ended', () => {
    maybeAutoAdvance();
  });

  async function maybeAutoAdvance() {
    if (!creator?.autoPlay || autoPlayInFlight) return;
    if (!currentQueue.length) return;
    autoPlayInFlight = true;
    await playMessage(currentQueue[0].id);
    autoPlayInFlight = false;
  }

  const socket = io();
  socket.on('connect', () => socket.emit('join:dashboard', { token, slug: creator?.slug }));

  socket.on('queue:update', (data) => {
    renderQueue(data.queue);
    if (creator?.autoPlay) maybeAutoAdvance();
  });

  socket.on('queue:new-message', () => {
    if (creator?.autoPlay) maybeAutoAdvance();
  });

  await loadMe();
  socket.emit('join:dashboard', { token, slug: creator.slug });
  await refreshQueue();
  maybeAutoAdvance();
})();
