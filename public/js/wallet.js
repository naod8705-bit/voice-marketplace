// Shared across viewer pages: tracks an anonymous per-browser wallet.
const Wallet = (() => {
  const KEY = 'voice_device_id';

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function getDeviceId() {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = uuid();
      localStorage.setItem(KEY, id);
    }
    return id;
  }

  async function ensure(displayName) {
    const res = await fetch('/api/wallet/ensure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: getDeviceId(), displayName })
    });
    return res.json();
  }

  async function balance() {
    const res = await fetch(`/api/wallet/${getDeviceId()}`);
    if (!res.ok) return { balanceCredits: 0 };
    return res.json();
  }

  async function addDemoCredits(amount) {
    const res = await fetch(`/api/wallet/${getDeviceId()}/add-demo-credits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount })
    });
    return res.json();
  }

  return { getDeviceId, ensure, balance, addDemoCredits };
})();
