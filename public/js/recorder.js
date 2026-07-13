// Press-and-hold voice recorder built on MediaRecorder. Auto-stops at
// MAX_SECONDS so nobody can submit an oversized clip.
const VoiceRecorder = (() => {
  const MAX_SECONDS = 15;
  let mediaRecorder, stream, chunks = [], startedAt = 0, timerHandle = null;
  let onTick = () => {}, onStop = () => {};

  async function start() {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    chunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    mediaRecorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(timerHandle);
      const blob = new Blob(chunks, { type: mediaRecorder.mimeType || 'audio/webm' });
      const duration = Math.min((Date.now() - startedAt) / 1000, MAX_SECONDS);
      onStop(blob, duration);
    };
    mediaRecorder.start();
    startedAt = Date.now();
    timerHandle = setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000;
      onTick(elapsed);
      if (elapsed >= MAX_SECONDS) stop();
    }, 100);
  }

  function stop() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
  }

  function setHandlers({ tick, stopped }) {
    if (tick) onTick = tick;
    if (stopped) onStop = stopped;
  }

  return { start, stop, setHandlers, MAX_SECONDS };
})();
