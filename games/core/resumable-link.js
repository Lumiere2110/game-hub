const VERSION = 1;

export function createResumableLink(net, {
  onStatus, onData, onRoom, getCredential = () => null, saveCredential = () => {},
  makeCredential = () => crypto.randomUUID(), graceMs = 30_000, handshakeMs = 4500
}) {
  let role, code, admission, credential, deadline, attempt, status;
  let retryTimer, timeout;
  const publish = next => { status = next; onStatus(next); };
  const packet = (type, fields) => ({ ...fields, version: VERSION, type });

  function stopTimers() {
    clearTimeout(retryTimer);
    clearTimeout(timeout);
  }

  function close() {
    stopTimers();
    role = null;
    status = null;
    net.close();
  }

  function send(data) {
    if (status === 'ready') net.send({ ...data, version: VERSION });
  }

  function end(reason) {
    close();
    publish(reason);
  }

  function waitForGuest() {
    deadline = Date.now() + graceMs;
    publish('reconnecting');
    timeout = setTimeout(() => end('expired'), graceMs);
  }

  function reject() {
    net.send(packet('rejected'));
    clearTimeout(retryTimer);
    retryTimer = setTimeout(net.drop, 200);
  }

  function host(ticket) {
    close();
    role = 'host';
    admission = ticket || null;
    credential = null;
    deadline = null;
    publish('connecting');
    net.host({
      onRoom,
      onOpen() {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(net.drop, handshakeMs);
      },
      onData(data) {
        if (data.version !== VERSION) return;
        if (status === 'ready') {
          if (data.type !== 'hello') onData(data);
          return;
        }
        if (data.type !== 'hello') return;
        if ((data.admission || null) !== admission ||
            (credential ? data.credential !== credential : Boolean(data.credential)) ||
            (deadline && Date.now() >= deadline)) {
          reject();
          return;
        }
        stopTimers();
        deadline = null;
        const resumed = Boolean(credential);
        credential ||= makeCredential();
        net.send(packet('welcome', { credential }));
        status = 'ready';
        onStatus(resumed ? 'resumed' : 'ready');
      },
      onClose() {
        clearTimeout(retryTimer);
        if (status === 'ready') waitForGuest();
      },
      onError() { if (!credential) end('error'); }
    });
  }

  function scheduleRetry() {
    stopTimers();
    net.close();
    if (!credential) { end('error'); return; }
    if (!deadline) {
      deadline = Date.now() + graceMs;
      attempt = 0;
      publish('reconnecting');
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) { end('expired'); return; }
    retryTimer = setTimeout(connect, Math.min(remaining, 400 * 2 ** Math.min(attempt++, 3)));
  }

  function connect() {
    if (deadline && Date.now() >= deadline) { end('expired'); return; }
    timeout = setTimeout(scheduleRetry, Math.min(handshakeMs, deadline ? deadline - Date.now() : handshakeMs));
    net.join(code, {
      onOpen() { net.send(packet('hello', { admission, credential })); },
      onData(data) {
        if (data.type === 'full' || (data.version === VERSION && data.type === 'rejected')) {
          if (credential) scheduleRetry();
          else end('rejected');
          return;
        }
        if (data.version !== VERSION) return;
        if (data.type === 'welcome' && status !== 'ready' &&
            typeof data.credential === 'string' && (!credential || credential === data.credential)) {
          stopTimers();
          deadline = null;
          credential = data.credential;
          saveCredential(code, credential);
          publish('ready');
        } else if (status === 'ready' && data.type !== 'welcome') onData(data);
      },
      onClose: scheduleRetry,
      onError: scheduleRetry
    });
  }

  function join(roomCode, ticket) {
    close();
    role = 'guest';
    code = roomCode;
    admission = ticket || null;
    credential = getCredential(code);
    deadline = credential ? Date.now() + graceMs : null;
    attempt = 0;
    publish(credential ? 'reconnecting' : 'connecting');
    connect();
  }

  function leave() {
    if (role === 'guest' && status === 'ready') send({ type: 'leave' });
    close();
  }

  return { host, join, close, leave, send, get ready() { return status === 'ready'; } };
}

