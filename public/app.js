const $ = id => document.getElementById(id);
const status = $('status'), result = $('result'), code = $('code'), tabsBox = $('tabs');
const files = { html: '', css: '', js: '' };
const names = { html: 'index.html', css: 'style.css', js: 'script.js' };
const labels = { html: 'HTML', css: 'CSS', js: 'JavaScript' };
let current = 'html';

function say(text, err) { status.textContent = text; status.className = 'status' + (err ? ' err' : ''); }

async function api(url) {
  const r = await fetch('/api/fetch?url=' + encodeURIComponent(url));
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || 'Erreur');
  return d;
}

function abs(href, base) { try { return new URL(href, base).href; } catch (e) { return null; } }

async function collect(urls) {
  const done = await Promise.allSettled(urls.map(api));
  return done.map((d, i) => d.status === 'fulfilled'
    ? '/* ===== ' + urls[i] + ' ===== */\n' + d.value.body
    : '/* Impossible de récupérer ' + urls[i] + ' */').join('\n\n');
}

function showTabs() {
  tabsBox.replaceChildren();
  Object.keys(files).forEach(k => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tab' + (k === current ? ' on' : '');
    b.textContent = labels[k] + ' (' + (files[k] ? files[k].split('\n').length : 0) + ' lignes)';
    b.addEventListener('click', () => { current = k; showTabs(); });
    tabsBox.appendChild(b);
  });
  code.textContent = files[current] || 'Rien à afficher ici pour ce site.';
}

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  let url = $('url').value.trim();
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  result.hidden = true;
  say('Récupération de la page…');
  try {
    const main = await api(url);
    const doc = new DOMParser().parseFromString(main.body, 'text/html');

    const cssUrls = [...doc.querySelectorAll('link[rel~="stylesheet"][href]')].slice(0, 10)
      .map(l => abs(l.getAttribute('href'), main.url)).filter(Boolean);
    const jsUrls = [...doc.querySelectorAll('script[src]')].slice(0, 10)
      .map(s => abs(s.getAttribute('src'), main.url)).filter(Boolean);
    const inlineCss = [...doc.querySelectorAll('style')].map(s => s.textContent.trim()).filter(Boolean);
    const inlineJs = [...doc.querySelectorAll('script:not([src])')].map(s => s.textContent.trim()).filter(Boolean);

    say('Récupération des fichiers CSS et JavaScript…');
    const [extCss, extJs] = await Promise.all([collect(cssUrls), collect(jsUrls)]);

    files.html = main.body;
    files.css = [inlineCss.length ? '/* ===== CSS dans la page ===== */\n' + inlineCss.join('\n\n') : '', extCss].filter(Boolean).join('\n\n');
    files.js = [inlineJs.length ? '/* ===== JavaScript dans la page ===== */\n' + inlineJs.join('\n\n') : '', extJs].filter(Boolean).join('\n\n');

    current = 'html';
    showTabs();
    result.hidden = false;
    say('Terminé : ' + main.url);
  } catch (err) {
    say(err.message, true);
  }
});

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(files[current]); say('Copié.'); }
  catch (e) { say('Copie impossible, sélectionne le texte à la main.', true); }
});

$('dl').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([files[current]], { type: 'text/plain' }));
  a.download = names[current];
  a.click();
  URL.revokeObjectURL(a.href);
});
