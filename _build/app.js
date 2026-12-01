/* ===== OGQ 이모티콘 스튜디오 · app ===== */
(function () {
  'use strict';

  /* ---------------- utils ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function el(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'html') n.innerHTML = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v);
      }
    }
    for (var i = 2; i < arguments.length; i++) append(n, arguments[i]);
    return n;
  }
  function append(n, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { append(n, k); }); return; }
    n.appendChild(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
  }
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function tick() { return new Promise(function (r) { requestAnimationFrame(function () { r(); }); }); }

  /* ---------------- toast / busy ---------------- */
  var toastEl = $('#toast'), toastTimer = null;
  function toast(msg, kind) {
    toastEl.textContent = msg;
    toastEl.className = 'toast on' + (kind === 'ok' ? ' ok' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = 'toast'; }, 2200);
  }
  var busyEl = $('#busy'), busyTxt = $('#busy-txt');
  function showBusy(t) { busyTxt.textContent = t || '잠시만요…'; busyEl.hidden = false; }
  function busyText(t) { busyTxt.textContent = t; }
  function hideBusy() { busyEl.hidden = true; }

  /* ---------------- clipboard ---------------- */
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.left = '0';
    document.body.appendChild(ta);
    ta.select();
    try { ta.setSelectionRange(0, text.length); } catch (e) {}
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
  function copyText(text) {
    return new Promise(function (res) {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { res(true); }, function () { res(fallbackCopy(text)); });
      } else {
        res(fallbackCopy(text));
      }
    });
  }
  function copyWithToast(text, okMsg) {
    return copyText(text).then(function (ok) {
      if (ok) toast(okMsg || '프롬프트를 복사했어요 ✓', 'ok');
      else toast('복사가 안 됐어요. 프롬프트를 길게 눌러 복사해 주세요.');
      return ok;
    });
  }

  /* ---------------- tabs ---------------- */
  var TABS = ['maker', 'poses', 'organizer'];
  function showTab(name, opts) {
    if (TABS.indexOf(name) < 0) name = 'maker';
    TABS.forEach(function (t) {
      var btn = $('#tabbtn-' + t), panel = $('#panel-' + t);
      var on = t === name;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
      panel.hidden = !on;
    });
    document.body.setAttribute('data-tab', name);
    if (name === 'poses') refreshCharBar();
    if (name === 'organizer') { requestAnimationFrame(repaintAll); }
    if (!opts || opts.scroll !== false) window.scrollTo(0, 0);
    try { history.replaceState(null, '', '#' + name); } catch (e) {}
  }
  TABS.forEach(function (t) {
    $('#tabbtn-' + t).addEventListener('click', function () { showTab(t); });
  });

  /* =====================================================================
     TAB 1 · 캐릭터 프롬프트 빌더
     ===================================================================== */
  var CHAR_KEY = 'ogq.char.v1';
  var wiz = { step: 0, sel: {} };

  function savedChar() { return LS.get(CHAR_KEY, null); }

  function selValue(sel, key) {
    var v = wiz.sel[key];
    if (!v) return null;
    if (v.custom) {
      var txt = (v.text || '').trim();
      return txt ? { label: txt, detail: '위에서 말한 캐릭터를 이모티콘용으로 단순화한 아기자기한 버전', custom: true } : null;
    }
    return v;
  }
  function selLabel(sel, key) { var v = selValue(sel, key); return v ? v.label : ''; }

  function renderIntro() {
    var ch = savedChar();
    var box = $('#maker-saved');
    box.innerHTML = '';
    if (ch) {
      box.hidden = false;
      var em = (CHAR_STEPS[0].opts.filter(function (o) { return o.label === ch.kind.label; })[0] || {}).emoji || '🎨';
      box.appendChild(el('span', { class: 'em', text: em }));
      var tx = el('div', { style: 'flex:1;min-width:0' });
      tx.appendChild(el('b', { text: '저장된 캐릭터 · ' + ch.kind.label }));
      tx.appendChild(el('span', { text: [ch.style.label, ch.mood.label, ch.color.label, ch.use.label].join(' · ') }));
      box.appendChild(tx);
      box.appendChild(el('button', { class: 'go', type: 'button', text: '프롬프트 보기', onclick: function () { showResult(ch); } }));
    } else {
      box.hidden = true;
    }
  }

  function showWizardStep(i) {
    wiz.step = clamp(i, 0, CHAR_STEPS.length - 1);
    var st = CHAR_STEPS[wiz.step];
    $('#maker-intro').hidden = true;
    $('#maker-result').hidden = true;
    $('#maker-wizard').hidden = false;

    $('#wiz-progress-fill').style.width = ((wiz.step + 1) / CHAR_STEPS.length * 100) + '%';
    $('#wiz-step-num').innerHTML = '<b>' + (wiz.step + 1) + '</b> / ' + CHAR_STEPS.length;
    $('#wiz-q').textContent = st.q;
    $('#wiz-sub').textContent = st.sub;
    $('#btn-next').textContent = wiz.step === CHAR_STEPS.length - 1 ? '프롬프트 만들기 →' : '다음 →';
    $('#btn-prev').disabled = wiz.step === 0;

    var wrap = $('#wiz-opts');
    wrap.innerHTML = '';
    var cur = wiz.sel[st.key];
    st.opts.forEach(function (o) {
      var active = cur && (o.custom ? cur.custom === true : (!cur.custom && cur.label === o.label));
      var b = el('button', {
        class: 'opt', type: 'button', 'aria-pressed': active ? 'true' : 'false',
        onclick: function () {
          if (o.custom) wiz.sel[st.key] = { custom: true, text: (cur && cur.custom ? cur.text : '') || '' };
          else wiz.sel[st.key] = { label: o.label, detail: o.detail };
          renderWizardStep(true);
        }
      });
      if (o.emoji) b.appendChild(el('span', { class: 'em', text: o.emoji }));
      b.appendChild(el('span', { class: 'nm', text: o.label }));
      wrap.appendChild(b);
    });

    var custom = wiz.sel[st.key];
    var customOpt = st.opts.filter(function (o) { return o.custom; })[0];
    var cb = $('#wiz-custom');
    if (custom && custom.custom) {
      cb.hidden = false;
      var input = $('#wiz-input');
      input.placeholder = (customOpt && customOpt.placeholder) || '직접 입력';
      if (input.value !== (custom.text || '')) input.value = custom.text || '';
    } else {
      cb.hidden = true;
    }
    updateNextState();
    window.scrollTo(0, 0);
  }

  function renderWizardStep(keepInput) {
    var st = CHAR_STEPS[wiz.step];
    var cur = wiz.sel[st.key];
    var wrap = $('#wiz-opts');
    $$('.opt', wrap).forEach(function (b, idx) {
      var o = st.opts[idx];
      var active = cur && (o.custom ? cur.custom === true : (!cur.custom && cur.label === o.label));
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var customOpt = st.opts.filter(function (o) { return o.custom; })[0];
    var cb = $('#wiz-custom'), input = $('#wiz-input');
    if (cur && cur.custom) {
      cb.hidden = false;
      input.placeholder = (customOpt && customOpt.placeholder) || '직접 입력';
      if (!keepInput) input.value = cur.text || '';
    } else {
      cb.hidden = true;
    }
    updateNextState();
  }

  function updateNextState() {
    var st = CHAR_STEPS[wiz.step];
    $('#btn-next').disabled = !selValue(wiz.sel, st.key);
  }

  function startWizard(keep) {
    if (!keep) wiz.sel = {};
    wiz.step = 0;
    showWizardStep(0);
  }

  function seedFromSaved(ch) {
    // 저장된 캐릭터를 5단계 선택값으로 되돌립니다
    wiz.sel = {};
    CHAR_STEPS.forEach(function (st) {
      var label = ch[st.key] && ch[st.key].label;
      if (!label) return;
      var opt = st.opts.filter(function (o) { return o.label === label; })[0];
      if (opt && !opt.custom) wiz.sel[st.key] = { label: opt.label, detail: opt.detail };
      else wiz.sel[st.key] = { custom: true, text: label };
    });
  }

  function buildCharPrompt(sel) {
    var k = sel.kind, s = sel.style, m = sel.mood, c = sel.color, u = sel.use;
    var L = [];
    L.push('🎨 OGQ 이모티콘 · 기준 캐릭터 프롬프트');
    L.push('');
    L.push('네이버 OGQ 마켓(블로그·리뷰용 스티커)에 올릴 손그림 이모티콘 세트의 기준 캐릭터 한 마리를 그려 주세요.');
    L.push('');
    L.push('[캐릭터] ' + k.label + ' — ' + k.detail);
    L.push('[그림체] ' + s.label + ' — ' + s.detail);
    L.push('[분위기] ' + m.label + ' — ' + m.detail);
    L.push('[컬러] ' + c.label + ' — ' + c.detail);
    L.push('[용도] ' + u.label + ' — ' + u.detail);
    L.push('');
    L.push('[OGQ 인기 차트에서 통하는 방식]');
    L.push('1. 2등신 비율 — 머리와 몸이 거의 같은 크기, 팔다리는 짧고 통통하게. 볼과 몸이 살짝 찌그러진 비대칭 실루엣으로 그려 주세요. 기계적으로 완벽한 좌우 대칭은 피하세요.');
    L.push('2. 색은 2~3가지 톤온톤 팔레트로 제한하고, 다크브라운(#3A2E28) 굵은 손그림 외곽선을 넣어 주세요. 작은 썸네일에서도 형태가 또렷하게 읽혀야 해요.');
    L.push('3. 캐릭터를 프레임에 크게 — 사방 여백을 5% 이내로 줄여 주세요. (나중에 740×640 스티커에 꽉 차게 자를 예정)');
    L.push('4. 얼굴은 점 눈·작은 입·볼터치 정도로 단순하게. 과한 디테일·복잡한 무늬·그림자는 넣지 마세요.');
    L.push('');
    L.push('[꼭 지켜 주세요]');
    L.push('· 매끈한 3D·플라스틱 광택·그라데이션·에어브러시 느낌은 쓰지 마세요. 손그림 브러시 질감과 살짝 거친 선을 남겨 주세요.');
    L.push('· 배경은 완전한 흰색(#FFFFFF)만. 바닥 그림자·프레임·워터마크·글자는 넣지 마세요.');
    L.push('· 다크모드에서도 보이도록 흰 키라인(테두리)을 넣을 수 있게, 실루엣은 단순하게 그려 주세요.');
    L.push('· 나중에 같은 캐릭터로 24가지 포즈를 이어 그릴 수 있게, 특징이 분명한 기준 도안으로 그려 주세요.');
    L.push('· 정사각형 1024×1024 이상, 선명한 PNG.');
    L.push('');
    L.push('※ 마음에 드는 결과가 나오면 그 이미지를 기준 캐릭터로 저장해 두고, 포즈를 뽑을 때 함께 첨부해 주세요.');
    return L.join('\n');
  }

  function showResult(ch) {
    var prompt = buildCharPrompt(ch);
    $('#maker-intro').hidden = true;
    $('#maker-wizard').hidden = true;
    $('#maker-result').hidden = false;

    var sum = $('#res-summary');
    sum.innerHTML = '';
    [ch.kind, ch.style, ch.mood, ch.color, ch.use].forEach(function (v) {
      sum.appendChild(el('span', { text: v.label }));
    });
    $('#res-prompt').textContent = prompt;
    $('#btn-copy-char').onclick = function () { copyWithToast(prompt, '캐릭터 프롬프트를 복사했어요 ✓'); };
    window.scrollTo(0, 0);
  }

  $('#btn-start').addEventListener('click', function () {
    var ch = savedChar();
    if (ch) { seedFromSaved(ch); wiz.step = 0; showWizardStep(0); }
    else { startWizard(false); }
  });
  $('#btn-restart').addEventListener('click', function () {
    LS.del(CHAR_KEY);
    wiz.sel = {};
    wiz.step = 0;
    $('#maker-result').hidden = true;
    $('#maker-wizard').hidden = true;
    $('#maker-intro').hidden = false;
    renderIntro();
    window.scrollTo(0, 0);
  });
  $('#btn-goto-poses').addEventListener('click', function () { showTab('poses'); });
  $('#btn-prev').addEventListener('click', function () {
    if (wiz.step > 0) showWizardStep(wiz.step - 1);
  });
  $('#btn-next').addEventListener('click', function () {
    if ($('#btn-next').disabled) return;
    if (wiz.step < CHAR_STEPS.length - 1) { showWizardStep(wiz.step + 1); return; }
    var sel = {};
    var ok = true;
    CHAR_STEPS.forEach(function (st) {
      var v = selValue(null, st.key);
      if (!v) { ok = false; return; }
      sel[st.key] = v;
    });
    if (!ok) { toast('모든 단계를 골라 주세요'); return; }
    var ch = { kind: sel.kind, style: sel.style, mood: sel.mood, color: sel.color, use: sel.use, at: Date.now() };
    LS.set(CHAR_KEY, ch);
    showResult(ch);
  });
  $('#wiz-input').addEventListener('input', function (e) {
    var st = CHAR_STEPS[wiz.step];
    if (!wiz.sel[st.key] || !wiz.sel[st.key].custom) wiz.sel[st.key] = { custom: true, text: '' };
    wiz.sel[st.key].text = e.target.value;
    updateNextState();
  });

  /* =====================================================================
     TAB 2 · 포즈 프롬프트
     ===================================================================== */
  var PHRASE_KEY = 'ogq.phrase.v1';
  var poseState = { cat: 'daily', pos: 'top' };

  function refreshCharBar() {
    var ch = savedChar();
    var bar = $('#pose-charbar');
    if (ch) {
      bar.classList.remove('warn');
      $('#pose-char-em').textContent = (CHAR_STEPS[0].opts.filter(function (o) { return o.label === ch.kind.label; })[0] || {}).emoji || '🎨';
      $('#pose-char-tx').textContent = '내 캐릭터 · ' + ch.kind.label;
      $('#pose-char-sub').textContent = [ch.style.label, ch.mood.label, ch.color.label].join(' · ');
      $('#btn-pose-char-edit').textContent = '바꾸기';
    } else {
      bar.classList.add('warn');
      $('#pose-char-em').textContent = '🎨';
      $('#pose-char-tx').textContent = '캐릭터를 먼저 만들어 주세요';
      $('#pose-char-sub').textContent = '탭 1에서 만든 캐릭터가 프롬프트에 자동으로 들어가요';
      $('#btn-pose-char-edit').textContent = '만들기';
    }
  }
  $('#btn-pose-char-edit').addEventListener('click', function () {
    showTab('maker');
    var ch = savedChar();
    if (ch) { seedFromSaved(ch); showWizardStep(0); }
  });

  function buildPosePrompt(p) {
    var ch = savedChar();
    var phrase = ($('#pose-phrase').value || '').trim();
    var pos = poseState.pos;
    var L = [];
    L.push('🕺 이모티콘 프롬프트 · ' + pad2(p.no) + ' ' + p.name);
    L.push('');
    if (p.cat === 'deco') {
      L.push('이모티콘 세트에 넣을 장식(데코) 요소를 그려 주세요.');
      L.push('');
      L.push('[그림체] ' + (ch ? ch.style.label : '손그림 굵은 외곽선') + ' — 손그림 브러시 질감 유지');
      L.push('[컬러] ' + (ch ? ch.color.label : '크림/베이지'));
      L.push('[장면] ' + p.prompt);
      L.push('');
      L.push('[지킬 것]');
      L.push('· 캐릭터 없이 장식만 그려 주세요.');
      L.push('· 배경은 완전한 흰색(#FFFFFF). 그림자·바닥·프레임 없음.');
      L.push('· 가로로 길게, 화면 가운데에 꽉 차게 그려 주세요. 손그림 선 굵기와 질감은 기준 이미지와 같게.');
      if (phrase) {
        L.push('· 손글씨 문구 "' + phrase + '"는 장식과 겹치지 않게 ' + (pos === 'top' ? '위쪽' : '아래쪽') + '에 손글씨 느낌으로.');
      } else {
        L.push('· 글자·숫자는 넣지 마세요.');
      }
      L.push('· 3D·광택·기계적 대칭 금지. 정사각형 1024×1024 이상.');
      return L.join('\n');
    }

    L.push('첨부한 기준 캐릭터와 똑같은 캐릭터로, 아래 장면을 그려 주세요.');
    L.push('');
    L.push('[캐릭터 유지] ' + (ch ? [ch.kind.label, ch.style.label, ch.mood.label, ch.color.label].join(' · ') : '탭 1에서 만든 기준 캐릭터와 같은 캐릭터'));
    L.push('[장면] ' + p.prompt);
    if (phrase) {
      L.push('[손글씨 문구] "' + phrase + '" — 그림 ' + (pos === 'top' ? '위쪽' : '아래쪽') + ' 여백에 손글씨 느낌으로 (굵은 펜, 살짝 기울여, 캐릭터를 가리지 않게)');
    }
    L.push('');
    L.push('[지킬 것]');
    L.push('· 그림체·색·비율은 첨부한 기준 이미지와 똑같이(2등신 찌글말랑 · 2~3색 톤온톤 · 다크브라운 굵은 외곽선). 캐릭터가 달라 보이면 다시 그려 주세요.');
    L.push('· 배경은 완전한 흰색(#FFFFFF). 그림자·바닥·프레임 없음.');
    L.push('· 플라스틱 광택·3D·기계적인 좌우 대칭은 금지. 손그림 브러시 질감 유지.');
    L.push('· 캐릭터를 프레임에 크게, 여백은 사방 5% 이내.');
    L.push(phrase ? '· 글자는 위에 적은 손글씨 문구만. 다른 텍스트·워터마크 금지.' : '· 글자·숫자·워터마크는 넣지 마세요.');
    L.push('· 정사각형 1024×1024 이상, 선명한 PNG.');
    return L.join('\n');
  }

  function renderCats() {
    var wrap = $('#cats');
    wrap.innerHTML = '';
    POSE_CATS.forEach(function (c) {
      var b = el('button', {
        class: 'cat', type: 'button', role: 'tab', 'aria-selected': poseState.cat === c.key ? 'true' : 'false',
        onclick: function () {
          poseState.cat = c.key;
          renderCats(); renderPoses();
        }
      }, c.label);
      wrap.appendChild(b);
    });
    var cur = POSE_CATS.filter(function (c) { return c.key === poseState.cat; })[0];
    $('#pose-count').textContent = cur.count + '개 장면';
  }

  function renderPoses() {
    var list = $('#pose-list');
    list.innerHTML = '';
    POSES.filter(function (p) { return p.cat === poseState.cat; }).forEach(function (p) {
      var card = el('article', { class: 'pose' });
      var head = el('div', { class: 'head' });
      head.appendChild(el('span', { class: 'no', text: pad2(p.no) }));
      head.appendChild(el('h3', { text: p.name }));
      card.appendChild(head);
      card.appendChild(el('p', { text: p.desc }));
      if (p.cat === 'deco') card.appendChild(el('div', { class: 'deco-note', text: '🖇 캐릭터 없이 장식만 그리는 장면이에요.' }));
      if (p.chips && p.chips.length) {
        var row = el('div', { class: 'pchips' });
        row.appendChild(el('span', { class: 'pchips-lb', text: '추천 문구' }));
        p.chips.forEach(function (t) {
          row.appendChild(el('button', {
            class: 'pchip', type: 'button', text: t,
            onclick: function () {
              $('#pose-phrase').value = t;
              LS.set(PHRASE_KEY, { text: t, pos: poseState.pos });
              toast('"' + t + '" 문구를 넣었어요 — 복사하면 함께 들어가요', 'ok');
            }
          }));
        });
        card.appendChild(row);
      }
      card.appendChild(el('button', {
        class: 'btn-copy', type: 'button', 'data-no': String(p.no),
        onclick: function () { copyWithToast(buildPosePrompt(p), pad2(p.no) + ' ' + p.name + ' 프롬프트를 복사했어요 ✓'); }
      }, '프롬프트 복사'));
      list.appendChild(card);
    });
  }

  (function initPhrase() {
    var v = LS.get(PHRASE_KEY, null);
    if (v && typeof v.text === 'string') {
      $('#pose-phrase').value = v.text;
      poseState.pos = v.pos === 'bottom' ? 'bottom' : 'top';
    }
    function syncPos() {
      $$('#posseg button').forEach(function (b) {
        b.setAttribute('aria-pressed', b.getAttribute('data-pos') === poseState.pos ? 'true' : 'false');
      });
    }
    syncPos();
    $('#pose-phrase').addEventListener('input', function () {
      LS.set(PHRASE_KEY, { text: $('#pose-phrase').value, pos: poseState.pos });
    });
    $$('#posseg button').forEach(function (b) {
      b.addEventListener('click', function () {
        poseState.pos = b.getAttribute('data-pos');
        syncPos();
        LS.set(PHRASE_KEY, { text: $('#pose-phrase').value, pos: poseState.pos });
      });
    });
    $('#btn-phrase-clear').addEventListener('click', function () {
      $('#pose-phrase').value = '';
      LS.set(PHRASE_KEY, { text: '', pos: poseState.pos });
      $('#pose-phrase').focus();
    });
  })();

  /* =====================================================================
     TAB 3 · 이모티콘 정리기
     ===================================================================== */
  var ORG_KEY = 'ogq.org.v1';
  var PROMPT_KEY = 'ogq.cutphrase.v1';
  var org = { cuts: [], main: 0, dark: false, keyline: true, removeBg: true, margin: true, busy: false };
  (function initOrgPrefs() {
    var v = LS.get(ORG_KEY, null);
    if (v) {
      org.dark = !!v.dark;
      org.keyline = v.keyline !== false;
      org.removeBg = v.removeBg !== false;
      org.margin = v.margin !== false;
    }
  })();
  function saveOrgPrefs() { LS.set(ORG_KEY, { dark: org.dark, keyline: org.keyline, removeBg: org.removeBg, margin: org.margin }); }

  var FONT_STACK = {
    round: "'Apple SD Gothic Neo','SF Pro Rounded',-apple-system,'Malgun Gothic',sans-serif",
    pen: "'Marker Felt','Chalkboard SE','Apple SD Gothic Neo',-apple-system,cursive",
    serif: "'AppleMyungjo','Nanum Myeongjo',Georgia,serif"
  };
  function newPhrase() {
    return { text: '', pos: 'bottom', size: 9, color: '#3A2E28', outline: true, outlineColor: '#FFFFFF', font: 'round' };
  }
  function lastPhraseStyle() { return LS.get(PROMPT_KEY, null); }

  /* ---- 이미지 처리 ---- */
  function loadImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        // 일부 브라우저는 onload 직후 decode 전 접근을 막습니다
        URL.revokeObjectURL(url);
        res(img);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('decode')); };
      img.src = url;
    });
  }

  function removeWhiteBg(id) {
    var d = id.data, w = id.width, h = id.height, n = w * h;
    var seen = new Uint8Array(n);
    var stack = new Int32Array(n);
    var sp = 0;
    var white = function (i) {
      var p = i << 2, r = d[p], g = d[p + 1], b = d[p + 2];
      var mn = Math.min(r, g, b), mx = Math.max(r, g, b);
      return mn >= 238 && mx - mn <= 12;
    };
    var near = function (i) {
      var p = i << 2, r = d[p], g = d[p + 1], b = d[p + 2];
      var mn = Math.min(r, g, b), mx = Math.max(r, g, b);
      return mn >= 213 && mx - mn <= 26;
    };
    var seed = function (i) { if (!seen[i] && white(i)) { seen[i] = 1; stack[sp++] = i; } };
    for (var x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (var y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (sp > 0) {
      var i = stack[--sp];
      var px = i % w, py = (i - px) / w;
      if (px > 0 && !seen[i - 1] && near(i - 1)) { seen[i - 1] = 1; stack[sp++] = i - 1; }
      if (px < w - 1 && !seen[i + 1] && near(i + 1)) { seen[i + 1] = 1; stack[sp++] = i + 1; }
      if (py > 0 && !seen[i - w] && near(i - w)) { seen[i - w] = 1; stack[sp++] = i - w; }
      if (py < h - 1 && !seen[i + w] && near(i + w)) { seen[i + w] = 1; stack[sp++] = i + w; }
    }
    for (var j = 0; j < n; j++) {
      var p = j << 2;
      if (seen[j]) { d[p + 3] = 0; continue; }
      var jx = j % w, jy = (j - jx) / w;
      var adj = (jx > 0 && seen[j - 1]) || (jx < w - 1 && seen[j + 1]) || (jy > 0 && seen[j - w]) || (jy < h - 1 && seen[j + w]);
      if (adj) {
        var mn = Math.min(d[p], d[p + 1], d[p + 2]);
        if (mn > 198) {
          var f = (255 - mn) / 57;
          if (f > 1) f = 1; if (f < 0) f = 0;
          d[p + 3] = Math.round(d[p + 3] * (1 - f));
        }
      }
    }
  }

  function contentBoxes(ctx, w, h) {
    var d = ctx.getImageData(0, 0, w, h).data;
    var ax0 = w, ay0 = h, ax1 = -1, ay1 = -1;
    var vx0 = w, vy0 = h, vx1 = -1, vy1 = -1;
    for (var y = 0; y < h; y++) {
      var row = y * w * 4;
      for (var x = 0; x < w; x++) {
        var p = row + x * 4;
        if (d[p + 3] <= 12) continue;
        if (x < ax0) ax0 = x;
        if (x > ax1) ax1 = x;
        if (y < ay0) ay0 = y;
        if (y > ay1) ay1 = y;
        var mn = Math.min(d[p], d[p + 1], d[p + 2]);
        if (mn < 244) {
          if (x < vx0) vx0 = x;
          if (x > vx1) vx1 = x;
          if (y < vy0) vy0 = y;
          if (y > vy1) vy1 = y;
        }
      }
    }
    function box(x0, y0, x1, y1, clampTo) {
      if (x1 < 0 || y1 < 0) return { x: 0, y: 0, w: clampTo[0], h: clampTo[1] };
      var bx0 = Math.max(0, x0 - 2), by0 = Math.max(0, y0 - 2);
      var bx1 = Math.min(clampTo[0] - 1, x1 + 2), by1 = Math.min(clampTo[1] - 1, y1 + 2);
      return { x: bx0, y: by0, w: bx1 - bx0 + 1, h: by1 - by0 + 1 };
    }
    var full = [w, h];
    return { a: box(ax0, ay0, ax1, ay1, full), v: box(vx0, vy0, vx1, vy1, full) };
  }

  function processCut(cut) {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () {
        var img = cut.img;
        var sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
        var MAX = 1400;
        var sc = Math.min(1, MAX / Math.max(sw, sh));
        var w = Math.max(1, Math.round(sw * sc)), h = Math.max(1, Math.round(sh * sc));
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        if (org.removeBg) {
          try {
            var id = ctx.getImageData(0, 0, w, h);
            removeWhiteBg(id);
            ctx.putImageData(id, 0, 0);
          } catch (e) { /* 같은 출처가 아니면 픽셀 접근이 막힐 수 있음 */ }
        }
        cut.proc = c;
        var boxes = contentBoxes(ctx, w, h);
        cut.pbox = boxes.a;
        cut.tbox = boxes.v;
        resolve(cut);
      });
    });
  }

  /* ---- 문구 그리기 ---- */
  function wrapLines(ctx, text, maxW) {
    var words = text.split(/\s+/).filter(function (w) { return w.length; });
    var lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var t = cur ? cur + ' ' + words[i] : words[i];
      if (ctx.measureText(t).width <= maxW || !cur) cur = t;
      else { lines.push(cur); cur = words[i]; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  function drawPhrase(ctx, W, H, ph, fontPx) {
    var text = (ph.text || '').trim();
    if (!text) return;
    ctx.save();
    ctx.font = '800 ' + fontPx + 'px ' + (FONT_STACK[ph.font] || FONT_STACK.round);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var maxW = W - Math.round(W * 0.10);
    var lines = wrapLines(ctx, text, maxW);
    var lh = fontPx * 1.18;
    var totalH = lines.length * lh;
    var margin = Math.round(H * 0.035) + fontPx * 0.16;
    var cy = ph.pos === 'top' ? (margin + totalH / 2) : (H - margin - totalH / 2);
    lines.forEach(function (ln, i) {
      var y = cy - totalH / 2 + lh / 2 + i * lh;
      if (ph.outline !== false) {
        ctx.lineWidth = Math.max(2, fontPx * 0.17);
        ctx.strokeStyle = ph.outlineColor || '#FFFFFF';
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.strokeText(ln, W / 2, y, maxW);
      }
      ctx.fillStyle = ph.color || '#3A2E28';
      ctx.fillText(ln, W / 2, y, maxW);
    });
    ctx.restore();
  }

  /* ---- 한 장 합성 ---- */
  function drawComposition(ctx, W, H, cut, opts) {
    var proc = cut.proc;
    if (!proc) return;
    var tighten = opts.margin !== undefined ? opts.margin : org.margin;
    var box = (tighten && cut.tbox) ? cut.tbox : (cut.pbox || { x: 0, y: 0, w: proc.width, h: proc.height });
    var ph = (opts.phrase && cut.phrase && (cut.phrase.text || '').trim()) ? cut.phrase : null;
    var kR = Math.max(1.2, Math.min(W, H) * 0.0125);
    var pad = Math.round(Math.min(W, H) * (tighten ? 0.012 : 0.06));
    if (tighten) pad = Math.max(pad, Math.ceil(kR) + 2);
    var top = pad, bottom = H - pad;
    var fontPx = ph ? Math.max(8, Math.round(W * (ph.size / 100))) : 0;
    var band = ph ? Math.round(fontPx * 1.3 + Math.min(W, H) * 0.035) : 0;
    if (ph) { if (ph.pos === 'top') top += band; else bottom -= band; }
    var availW = Math.max(1, W - pad * 2);
    var availH = Math.max(1, bottom - top);
    var sc = Math.min(availW / box.w, availH / box.h);
    var dw = Math.max(1, box.w * sc), dh = Math.max(1, box.h * sc);
    var dx = (W - dw) / 2, dy = top + (availH - dh) / 2;

    var art = document.createElement('canvas');
    art.width = W; art.height = H;
    var actx = art.getContext('2d');
    actx.imageSmoothingQuality = 'high';
    actx.drawImage(proc, box.x, box.y, box.w, box.h, dx, dy, dw, dh);

    if (opts.keyline) {
      var r = kR;
      var sil = document.createElement('canvas');
      sil.width = W; sil.height = H;
      var sctx = sil.getContext('2d');
      sctx.drawImage(art, 0, 0);
      sctx.globalCompositeOperation = 'source-in';
      sctx.fillStyle = '#FFFFFF';
      sctx.fillRect(0, 0, W, H);
      var N = 16, k, a;
      for (k = 0; k < N; k++) {
        a = k / N * Math.PI * 2;
        ctx.drawImage(sil, Math.cos(a) * r, Math.sin(a) * r);
      }
      for (k = 0; k < 8; k++) {
        a = (k + 0.5) / 8 * Math.PI * 2;
        ctx.drawImage(sil, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55);
      }
    }
    ctx.drawImage(art, 0, 0);
    if (ph) drawPhrase(ctx, W, H, ph, fontPx);
  }

  function composeTo(canvas, cut, W, H, opts) {
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    drawComposition(ctx, W, H, cut, opts || {});
    return canvas;
  }

  /* ---- 그리드 ---- */
  function renderGrid() {
    var grid = $('#org-grid');
    grid.innerHTML = '';
    for (var i = 0; i < 24; i++) {
      var cut = org.cuts[i];
      var cell = el('button', {
        class: 'cell' + (cut ? '' : ' empty'),
        type: 'button',
        'data-i': String(i),
        'aria-label': cut ? (i + 1) + '번째 컷 편집' : (i + 1) + '번째 칸 · 이미지 추가'
      });
      cell.appendChild(el('span', { class: 'cnum', text: String(i + 1) }));
      if (cut) {
        var cv = el('canvas', { class: 'cimg' });
        cv.width = 370; cv.height = 320;
        cell.appendChild(cv);
        if (i === org.main) cell.appendChild(el('span', { class: 'cmain', text: '대표' }));
        if ((cut.phrase && cut.phrase.text || '').trim()) cell.appendChild(el('span', { class: 'cpen', text: '✍️' }));
        cut.cell = cell; cut.canvas = cv;
        paintCell(i);
      } else {
        cell.appendChild(el('span', { class: 'cplus', text: '+' }));
      }
      grid.appendChild(cell);
    }
  }

  function paintCell(i) {
    var cut = org.cuts[i];
    if (!cut || !cut.canvas || !cut.proc) return;
    composeTo(cut.canvas, cut, 370, 320, { keyline: org.keyline, phrase: true });
  }
  function repaintAll() {
    for (var i = 0; i < org.cuts.length; i++) paintCell(i);
    if (editing >= 0) paintEditor();
  }

  function updateOrgBars() {
    var n = org.cuts.length;
    $('#org-count').innerHTML = '선택한 이미지 <b>' + n + '</b>장';
    var badge = $('#org-ready');
    if (n >= 24) { badge.className = 'readybadge ok'; badge.textContent = '✓ 24장 준비'; }
    else { badge.className = 'readybadge'; badge.textContent = n + ' / 24'; }
    $('#emptystate').hidden = n > 0;
    $('#org-grid').hidden = n === 0;
    var btn = $('#btn-export');
    btn.disabled = n === 0 || org.busy;
    btn.textContent = org.busy ? 'ZIP 만드는 중…' : (n ? 'OGQ 규격 ZIP 내려받기 (' + n + '장)' : 'OGQ 규격 ZIP 내려받기');
    $('#seg-light').setAttribute('aria-pressed', org.dark ? 'false' : 'true');
    $('#seg-dark').setAttribute('aria-pressed', org.dark ? 'true' : 'false');
    $('#tg-keyline').setAttribute('aria-pressed', org.keyline ? 'true' : 'false');
    $('#tg-bg').setAttribute('aria-pressed', org.removeBg ? 'true' : 'false');
    $('#tg-margin').setAttribute('aria-pressed', org.margin ? 'true' : 'false');
    $('#panel-organizer').classList.toggle('dark', org.dark);
    $('#btn-reselect').disabled = n === 0;
    $('#btn-clear').disabled = n === 0;
  }

  /* ---- 파일 넣기 ---- */
  var picking = false;
  function openPicker(replace) {
    if (org.cuts.length >= 24 && !replace) { toast('24장이 가득 찼어요'); return; }
    picking = !!replace;
    var inp = $('#input-file');
    inp.value = '';
    inp.click();
  }
  $('#input-file').addEventListener('change', function (e) {
    var files = e.target.files;
    if (!files || !files.length) return;
    addFiles(files, picking);
    picking = false;
  });

  function addFiles(fileList, replace) {
    var files = Array.prototype.slice.call(fileList).filter(function (f) {
      return /^image\//.test(f.type) || /\.(png|jpe?g|webp|heic|heif|gif|bmp)$/i.test(f.name);
    });
    if (!files.length) { toast('이미지 파일이 아니에요'); return; }
    if (replace) { org.cuts = []; org.main = 0; }
    var room = 24 - org.cuts.length;
    if (room <= 0) { toast('최대 24장까지 담을 수 있어요'); return; }
    var take = files.slice(0, room);
    if (files.length > room) toast('24장까지만 담았어요 (' + take.length + '장 추가)');
    showBusy('이미지를 준비하는 중…');
    var idx = 0, failed = 0;
    function step() {
      if (idx >= take.length) {
        hideBusy();
        renderGrid();
        updateOrgBars();
        if (failed) toast(failed + '장은 열지 못했어요 (HEIC 등)');
        return;
      }
      var f = take[idx];
      busyText('이미지를 준비하는 중… (' + (idx + 1) + '/' + take.length + ')');
      loadImage(f).then(function (img) {
        var cut = { id: 'c' + Date.now() + Math.random().toString(36).slice(2, 7), name: f.name, img: img, phrase: newPhrase(), proc: null, pbox: null };
        var st = lastPhraseStyle();
        if (st) {
          cut.phrase.pos = st.pos || 'bottom';
          cut.phrase.size = st.size || 9;
          cut.phrase.color = st.color || '#3A2E28';
          cut.phrase.outline = st.outline !== false;
          cut.phrase.outlineColor = st.outlineColor || '#FFFFFF';
          cut.phrase.font = st.font || 'round';
        }
        return processCut(cut).then(function () { org.cuts.push(cut); });
      }).catch(function (err) {
        failed++;
        console.warn('이미지를 읽지 못했어요:', f.name, err);
      }).then(function () { idx++; step(); });
    }
    step();
  }

  /* ---- 편집 시트 ---- */
  var editing = -1;
  function openEditor(i) {
    var cut = org.cuts[i];
    if (!cut) { openPicker(false); return; }
    editing = i;
    $('#ed-title').textContent = (i + 1) + '번 컷' + (i === org.main ? ' · 대표' : '');
    var ph = cut.phrase;
    $('#ed-text').value = ph.text || '';
    $('#ed-size').value = String(ph.size);
    $('#ed-size-val').textContent = ph.size + '%';
    setPressed('#ed-pos', 'data-pos', ph.pos);
    setPressed('#ed-fonts', 'data-font', ph.font || 'round');
    setPressed('#ed-colors', 'data-color', ph.color);
    setPressed('#ed-outcolors', 'data-color', ph.outlineColor || '#FFFFFF');
    $('#ed-outline').setAttribute('aria-pressed', ph.outline !== false ? 'true' : 'false');
    $('#ed-main').textContent = i === org.main ? '✓ 대표 이미지예요' : '대표 이미지로 지정';
    $('#ed-view').classList.toggle('dark', org.dark);
    $('#editor').hidden = false;
    document.body.classList.add('lock');
    paintEditor();
    setTimeout(function () { try { $('#ed-text').focus({ preventScroll: true }); } catch (e) { $('#ed-text').focus(); } }, 90);
  }
  function closeEditor() {
    $('#editor').hidden = true;
    document.body.classList.remove('lock');
    editing = -1;
    try { $('#ed-text').blur(); } catch (e) {}
  }
  function setPressed(sel, attr, val) {
    $$(sel + ' button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute(attr) === val ? 'true' : 'false');
    });
  }
  function paintEditor() {
    var cut = org.cuts[editing];
    if (!cut) return;
    composeTo($('#ed-canvas'), cut, 740, 640, { keyline: org.keyline, phrase: true });
  }
  var edRaf = 0;
  function queueEditorPaint() {
    if (edRaf) return;
    edRaf = requestAnimationFrame(function () { edRaf = 0; paintEditor(); });
  }
  function afterPhraseChange() {
    var cut = org.cuts[editing];
    if (!cut) return;
    rememberPhraseStyle(cut.phrase);
    queueEditorPaint();
    var cellIdx = editing;
    if (org.cuts[cellIdx] && org.cuts[cellIdx].cell) {
      // 셀의 ✍️ 배지 갱신
      var cell = org.cuts[cellIdx].cell;
      var pen = cell.querySelector('.cpen');
      var has = (cut.phrase.text || '').trim().length > 0;
      if (has && !pen) cell.appendChild(el('span', { class: 'cpen', text: '✍️' }));
      if (!has && pen) pen.remove();
      paintCell(cellIdx);
    }
  }
  function rememberPhraseStyle(ph) {
    LS.set(PROMPT_KEY, {
      pos: ph.pos, size: ph.size, color: ph.color,
      outline: ph.outline, outlineColor: ph.outlineColor, font: ph.font
    });
  }

  $('#ed-text').addEventListener('input', function (e) {
    var cut = org.cuts[editing];
    if (!cut) return;
    cut.phrase.text = e.target.value;
    afterPhraseChange();
  });
  $('#ed-size').addEventListener('input', function (e) {
    var cut = org.cuts[editing];
    if (!cut) return;
    cut.phrase.size = Number(e.target.value);
    $('#ed-size-val').textContent = cut.phrase.size + '%';
    afterPhraseChange();
  });
  $('#ed-outline').addEventListener('click', function () {
    var cut = org.cuts[editing];
    if (!cut) return;
    cut.phrase.outline = !(cut.phrase.outline !== false);
    $('#ed-outline').setAttribute('aria-pressed', cut.phrase.outline ? 'true' : 'false');
    afterPhraseChange();
  });
  function bindChips(sel, attr, apply) {
    $$(sel + ' button').forEach(function (b) {
      b.addEventListener('click', function () {
        var cut = org.cuts[editing];
        if (!cut) return;
        apply(cut.phrase, b.getAttribute(attr));
        setPressed(sel, attr, b.getAttribute(attr));
        afterPhraseChange();
      });
    });
  }
  bindChips('#ed-pos', 'data-pos', function (ph, v) { ph.pos = v; });
  bindChips('#ed-fonts', 'data-font', function (ph, v) { ph.font = v; });
  bindChips('#ed-colors', 'data-color', function (ph, v) { ph.color = v; });
  bindChips('#ed-outcolors', 'data-color', function (ph, v) { ph.outlineColor = v; });
  $('#ed-color-custom').addEventListener('input', function (e) {
    var cut = org.cuts[editing];
    if (!cut) return;
    cut.phrase.color = e.target.value;
    setPressed('#ed-colors', 'data-color', e.target.value);
    afterPhraseChange();
  });
  $('#ed-main').addEventListener('click', function () {
    if (editing < 0) return;
    org.main = editing;
    renderGrid();
    $('#ed-title').textContent = (editing + 1) + '번 컷 · 대표';
    $('#ed-main').textContent = '✓ 대표 이미지예요';
    toast('대표 이미지로 지정했어요', 'ok');
  });
  $('#ed-del').addEventListener('click', function () {
    if (editing < 0) return;
    var i = editing;
    if (!window.confirm((i + 1) + '번 컷을 지울까요?')) return;
    org.cuts.splice(i, 1);
    if (org.main === i) org.main = 0;
    else if (org.main > i) org.main--;
    if (org.main >= org.cuts.length) org.main = 0;
    closeEditor();
    renderGrid();
    updateOrgBars();
    toast('컷을 지웠어요');
  });
  $('#ed-close').addEventListener('click', closeEditor);
  $('#editor').querySelector('.backdrop').addEventListener('click', closeEditor);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('#editor').hidden) closeEditor();
  });

  /* ---- ZIP (STORE) ---- */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function buildZip(files) {
    var enc = new TextEncoder();
    var parts = [], central = [], offset = 0, total = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name);
      var data = f.data;
      var crc = crc32(data);
      var lh = new Uint8Array(30 + name.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(10, 0, true);
      dv.setUint16(12, 0x21, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true);
      dv.setUint16(28, 0, true);
      lh.set(name, 30);
      parts.push(lh, data);

      var ch = new Uint8Array(46 + name.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x21, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);

      offset += lh.length + data.length;
      total++;
    });
    var cdSize = central.reduce(function (s, c) { return s + c.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, total, true);
    ev.setUint16(10, total, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);
    return new Blob(parts.concat(central, [eocd]), { type: 'application/zip' });
  }

  function toBlob(canvas) {
    return new Promise(function (res) {
      if (canvas.toBlob) canvas.toBlob(function (b) { res(b); }, 'image/png');
      else {
        var url = canvas.toDataURL('image/png');
        var bin = atob(url.split(',')[1]);
        var u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        res(new Blob([u8], { type: 'image/png' }));
      }
    });
  }
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 30000);
  }

  $('#btn-export').addEventListener('click', function () {
    if (org.busy || !org.cuts.length) return;
    var n = org.cuts.length;
    org.busy = true;
    updateOrgBars();
    showBusy('OGQ 규격으로 만드는 중…');
    var files = [];
    var i = 0;
    function next() {
      if (i >= n) return finish();
      var cut = org.cuts[i];
      busyText('스티커 ' + (i + 1) + ' / ' + n + ' 만드는 중…');
      var cv = document.createElement('canvas');
      composeTo(cv, cut, 740, 640, { keyline: org.keyline, phrase: true });
      toBlob(cv).then(function (b) {
        return b.arrayBuffer();
      }).then(function (buf) {
        files.push({ name: pad2(i + 1) + '.png', data: new Uint8Array(buf) });
        i++;
        setTimeout(next, 0);
      }).catch(function (e) {
        console.warn(e);
        i++;
        setTimeout(next, 0);
      });
    }
    function finish() {
      var mainCut = org.cuts[org.main] || org.cuts[0];
      var mcv = document.createElement('canvas');
      composeTo(mcv, mainCut, 240, 240, { keyline: org.keyline, phrase: true });
      toBlob(mcv).then(function (b) { return b.arrayBuffer(); }).then(function (buf) {
        files.push({ name: 'main_240x240.png', data: new Uint8Array(buf) });
        var tcv = document.createElement('canvas');
        composeTo(tcv, mainCut, 96, 74, { keyline: false, phrase: false });
        return toBlob(tcv);
      }).then(function (b) { return b.arrayBuffer(); }).then(function (buf) {
        files.push({ name: 'tab_96x74.png', data: new Uint8Array(buf) });
        var zip = buildZip(files);
        var d = new Date();
        var stamp = d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
        downloadBlob(zip, 'ogq-emoticon-' + n + 'cut-' + stamp + '.zip');
        hideBusy();
        org.busy = false;
        updateOrgBars();
        toast(n + '장 + 메인 + 탭 이미지를 ZIP으로 담았어요 ✓', 'ok');
      }).catch(function (e) {
        console.warn(e);
        hideBusy();
        org.busy = false;
        updateOrgBars();
        toast('ZIP을 만들지 못했어요. 사진 수를 줄여 다시 시도해 주세요.');
      });
    }
    setTimeout(next, 60);
  });

  /* ---- 툴바 이벤트 ---- */
  $('#seg-light').addEventListener('click', function () { org.dark = false; saveOrgPrefs(); updateOrgBars(); if (editing >= 0) $('#ed-view').classList.remove('dark'); });
  $('#seg-dark').addEventListener('click', function () { org.dark = true; saveOrgPrefs(); updateOrgBars(); if (editing >= 0) $('#ed-view').classList.add('dark'); });
  $('#tg-keyline').addEventListener('click', function () {
    org.keyline = !org.keyline;
    saveOrgPrefs();
    updateOrgBars();
    repaintAll();
    toast(org.keyline ? '키라인(흰 테두리)을 켰어요' : '키라인을 껐어요');
  });
  $('#tg-margin').addEventListener('click', function () {
    org.margin = !org.margin;
    saveOrgPrefs();
    updateOrgBars();
    repaintAll();
    toast(org.margin ? '여백을 줄여 캐릭터를 최대한 크게 맞췄어요' : '여백을 넉넉하게 되돌렸어요');
  });
  var bgBusy = false;
  $('#tg-bg').addEventListener('click', function () {
    if (bgBusy) return;
    org.removeBg = !org.removeBg;
    saveOrgPrefs();
    updateOrgBars();
    if (!org.cuts.length) { toast(org.removeBg ? '배경 투명화를 켰어요' : '배경 투명화를 껐어요'); return; }
    bgBusy = true;
    showBusy('배경을 다시 정리하는 중…');
    var i = 0;
    function step() {
      if (i >= org.cuts.length) {
        hideBusy();
        bgBusy = false;
        repaintAll();
        toast(org.removeBg ? '흰 배경을 투명하게 바꿨어요' : '원본 배경으로 되돌렸어요');
        return;
      }
      busyText('배경 정리 중… ' + (i + 1) + ' / ' + org.cuts.length);
      processCut(org.cuts[i]).then(function () { i++; setTimeout(step, 0); });
    }
    step();
  });
  $('#btn-reselect').addEventListener('click', function () {
    if (!org.cuts.length) return;
    if (!window.confirm('지금 담은 ' + org.cuts.length + '장을 지우고 다시 고를까요?')) return;
    org.cuts = []; org.main = 0;
    renderGrid(); updateOrgBars();
    openPicker(true);
  });
  $('#btn-add').addEventListener('click', function () { openPicker(false); });
  $('#btn-empty-pick').addEventListener('click', function () { openPicker(false); });
  $('#btn-clear').addEventListener('click', function () {
    if (!org.cuts.length) return;
    if (!window.confirm('담은 이미지를 모두 지울까요?')) return;
    org.cuts = []; org.main = 0;
    renderGrid(); updateOrgBars();
    toast('모두 지웠어요');
  });
  $('#org-grid').addEventListener('click', function (e) {
    var cell = e.target.closest('.cell');
    if (!cell) return;
    var i = Number(cell.getAttribute('data-i'));
    if (!org.cuts[i]) openPicker(false);
    else openEditor(i);
  });

  /* ---------------- boot ---------------- */
  function init() {
    renderIntro();
    renderCats();
    renderPoses();
    refreshCharBar();
    renderGrid();
    updateOrgBars();
    var h = (location.hash || '').replace('#', '');
    var start = TABS.indexOf(h) >= 0 ? h : 'maker';
    showTab(start, { scroll: false });
    // 저장된 선택이 있으면 3단계부터 이어 찍을 수 있게 안내만 (인트로 유지)
    window.addEventListener('resize', function () {
      clearTimeout(window.__ogqRz);
      window.__ogqRz = setTimeout(function () { if (document.body.getAttribute('data-tab') === 'organizer') repaintAll(); }, 200);
    });
  }
  init();

  // 테스트·디버그용(화면에는 영향 없음)
  window.__ogq = { org: org, showTab: showTab, buildCharPrompt: buildCharPrompt, buildPosePrompt: buildPosePrompt, POSES: POSES, buildZip: buildZip };
})();
