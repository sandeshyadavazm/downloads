(function () {
  'use strict';
  const cfg = window.SITE_CONFIG;
  const data = window.SITE_DATA;
  const $ = (id) => document.getElementById(id);
  const YT_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
  let category = 'All';
  let serverConfig = null; // { requireSubscription: boolean }

  // All content is added with textContent, so data can never inject HTML.
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    });
    children.forEach((c) => c && node.append(c));
    return node;
  }

  function safeUrl(value) {
    try {
      // Files are uploaded without folders, so drop old folder names from local paths.
      const u = new URL(String(value).replace(/^(assets|downloads)\//, ''), location.href);
      return (u.protocol === 'https:' || u.origin === location.origin) ? u.href : '#';
    } catch (e) { return '#'; }
  }

  const subscribeUrl = () => {
    const u = new URL(safeUrl(data.channel.url));
    u.searchParams.set('sub_confirmation', '1');
    return u.href;
  };

  function renderChannel() {
    const c = data.channel;
    $('brandName').textContent = c.name;
    $('channelName').textContent = c.name;
    $('channelDesc').textContent = c.description;
    $('brandLogo').src = $('channelLogo').src = safeUrl(c.logo);
    $('subscribeBtn').href = subscribeUrl();
    if (data.announcement) {
      $('announcement').textContent = data.announcement;
      $('announcement').hidden = false;
    }
  }

  function renderFilters() {
    $('filters').replaceChildren(...['All', ...data.categories].map((name) => {
      const b = el('button', { type: 'button', class: 'chip', text: name, 'aria-pressed': String(name === category) });
      b.addEventListener('click', () => { category = name; renderFilters(); renderGrid(); });
      return b;
    }));
  }

  const meta = (f) => el('p', { class: 'meta' },
    el('span', { class: 'badge', text: f.format }),
    el('span', { text: f.size }),
    el('span', { text: f.category }));

  function renderGrid() {
    const q = $('search').value.trim().toLowerCase();
    const list = data.files.filter((f) =>
      (category === 'All' || f.category === category) &&
      [f.title, f.description, f.category, f.format].join(' ').toLowerCase().includes(q));
    $('resultCount').textContent = list.length
      ? `${list.length} file${list.length === 1 ? '' : 's'}`
      : 'No materials match. Try another word or category.';
    $('grid').replaceChildren(...list.map((f, i) => {
      const card = el('article', { class: 'card' },
        el('img', { src: safeUrl(f.thumbnail), alt: '', loading: 'lazy', width: '400', height: '225' }),
        el('div', { class: 'card-body' },
          el('h3', { text: f.title }),
          el('p', { class: 'muted', text: f.description }),
          meta(f),
          el('a', { class: 'btn primary', href: '#/file/' + encodeURIComponent(f.id), text: 'Download' })));
      card.style.animationDelay = Math.min(i * 60, 360) + 'ms';
      return card;
    }));
  }

  async function getServerConfig() {
    if (serverConfig) return serverConfig;
    const res = await fetch(cfg.apiBase + '/config');
    if (!res.ok) throw new Error('config');
    serverConfig = await res.json();
    return serverConfig;
  }

  function setStatus(box, message, type) {
    box.textContent = message;
    box.className = 'status ' + (type || '');
  }

  async function showFile(file) {
    const c = data.channel;
    const status = el('p', { class: 'status', role: 'status' });
    const actions = el('div', { class: 'actions' });
    const panel = el('section', { class: 'panel' },
      el('h2', { text: file.title }),
      el('p', { class: 'muted', text: file.description }),
      meta(file),
      el('div', { class: 'channel-row' },
        el('img', { class: 'avatar small', src: safeUrl(c.logo), alt: '', width: '56', height: '56' }),
        el('div', {}, el('strong', { text: c.name }),
          el('a', { href: safeUrl(c.url), target: '_blank', rel: 'noopener', text: 'Visit channel' })),
        el('a', { class: 'btn primary', href: subscribeUrl(), target: '_blank', rel: 'noopener', text: 'Subscribe' })),
      actions, status);
    const view = $('fileView');
    view.replaceChildren(el('a', { href: '#/', class: 'back', text: '← All materials' }), panel);

    // Public file: the link appears after the visitor visits the channel and returns.
    // This does NOT check or prove that they subscribed.
    if (!file.key) {
      panel.querySelector('.channel-row .btn').remove();
      const go = el('a', { class: 'btn primary', href: subscribeUrl(), target: '_blank', rel: 'noopener', text: 'Subscribe to get download link' });
      actions.append(go);
      setStatus(status, 'Tap the button, subscribe on YouTube, then come back to this page.');
      let left = false;
      const onChange = () => {
        if (document.visibilityState === 'hidden') { left = true; return; }
        if (!left) return;
        document.removeEventListener('visibilitychange', onChange);
        if (!go.isConnected) return;
        go.remove();
        actions.append(el('a', { class: 'btn dark', href: safeUrl(file.url), target: '_blank', rel: 'noopener', text: 'Download ' + file.format }));
        setStatus(status, 'Welcome back! Your download link is ready.', 'ok');
      };
      go.addEventListener('click', () => document.addEventListener('visibilitychange', onChange));
      return;
    }

    if (!cfg.apiBase || !cfg.googleClientId) {
      setStatus(status, 'This protected file is not available yet: the site owner has not finished setup.', 'error');
      return;
    }

    setStatus(status, 'Loading…');
    let server;
    try { server = await getServerConfig(); }
    catch (e) {
      setStatus(status, 'Cannot reach the download server.', 'error');
      const retry = el('button', { type: 'button', class: 'btn dark', text: 'Retry' });
      retry.addEventListener('click', () => showFile(file));
      actions.append(retry);
      return;
    }

    const gated = server.requireSubscription;
    setStatus(status, gated
      ? 'Sign in with the Google account you subscribe with. We check the subscription once and do not store your token.'
      : 'Sign in with Google to download. Subscribing is optional.');
    const signIn = el('button', { type: 'button', class: 'btn dark', text: 'Sign in with Google' });
    actions.append(signIn);
    signIn.addEventListener('click', () => authorise(file, gated, signIn, status, actions));
  }

  function authorise(file, gated, button, status, actions) {
    if (!window.google || !google.accounts) {
      setStatus(status, 'Google sign-in has not loaded. Check your connection or ad blocker, then tap the button again.', 'error');
      return;
    }
    const fail = (message) => {
      button.disabled = false;
      button.textContent = 'Retry / use another account';
      setStatus(status, message, 'error');
    };
    const client = google.accounts.oauth2.initTokenClient({
      client_id: cfg.googleClientId,
      scope: gated ? 'openid ' + YT_SCOPE : 'openid',
      prompt: 'select_account',
      error_callback: () => fail('The sign-in window was closed or blocked. Allow pop-ups and try again. If you opened this page inside another app, open it in Chrome or Safari.'),
      callback: async (token) => {
        if (token.error) return fail('Google sign-in was cancelled or refused.');
        if (gated && !google.accounts.oauth2.hasGrantedAllScopes(token, YT_SCOPE)) {
          return fail('The YouTube permission was not ticked, so the subscription cannot be checked. Retry and allow "View your YouTube account".');
        }
        setStatus(status, gated ? 'Checking your subscription…' : 'Preparing your download…');
        try {
          const res = await fetch(cfg.apiBase + '/authorize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token.access_token },
            body: JSON.stringify({ key: file.key })
          });
          const body = await res.json();
          if (!res.ok) return fail(body.message || 'The request failed. Please retry.');
          button.remove();
          actions.append(el('a', { class: 'btn primary', href: safeUrl(body.downloadUrl), text: 'Download ' + file.format + ' now' }));
          setStatus(status, (gated ? 'Subscription confirmed. ' : 'Signed in. ') + 'This link expires in 5 minutes.', 'ok');
        } catch (e) {
          fail('Network error. Please retry.');
        }
      }
    });
    button.disabled = true;
    setStatus(status, 'Waiting for Google sign-in…');
    client.requestAccessToken();
  }

  function route() {
    const match = location.hash.match(/^#\/file\/(.+)$/);
    let id = null;
    try { id = match && decodeURIComponent(match[1]); } catch (e) {}
    const file = id && data.files.find((f) => f.id === id);
    $('homeView').hidden = !!file;
    $('fileView').hidden = !file;
    if (file) { showFile(file); window.scrollTo(0, 0); }
  }

  document.querySelectorAll('[data-scroll]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    $(a.dataset.scroll).scrollIntoView({ behavior: 'smooth' });
  }));
  $('search').addEventListener('input', renderGrid);
  window.addEventListener('hashchange', route);
  renderChannel();
  renderFilters();
  renderGrid();
  route();
})();
