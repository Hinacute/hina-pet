// pet.js — 渲染层：状态机 + 右键菜单 + 单击互动 + 双击状态 + 拖拽（参考 agent-critter）
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const petEl = $('pet');
  const bubble = $('bubble');
  const bubbleText = $('bubbleText');
  const statusText = $('statusText');
  const statusDot = $('statusDot');
  const voiceAudio = $('voiceAudio');
  const confetti = $('confetti');
  const hinaImg = $('hinaImg');
  const settingsBtn = $('settingsBtn');
  const statusPill = $('statusPill');

  let config = { doneAfterMs: 30000, volume: 0.8, hasVoice: true, sessionsRoot: '' };
  let settings = { scale: 1, volume: 0.8, soundEnabled: true, voiceGroup: 'victory', skin: 'default' };
  let state = 'idle';
  let lastCelebrateIdx = 0;

  // ---------- 台词库 ----------
  const LINES = {
    idle: [
      '…好麻烦。不过，会等着老师的。',
      'Zzz…（午睡中）',
      '老师不在的时候，稍微休息一下也没问题吧…',
      '风纪委员会的工作，我确实完成得很好哦。',
    ],
    working: [
      '老师正在认真工作呢…',
      '嗯，我盯着呢，不会偷懒的。',
      '会话进行中…要加油啊，老师。',
      '（安静地看着输出…）',
    ],
    celebrate: [
      '搞定啦！老师的会话完成咯！',
      '任务完成！快去看看结果吧～',
      '完成了完成了！这样我也能休息了呢。',
      '辛苦了老师！成果已经出来了哦！',
      '风纪委员长认证：任务圆满完成！',
    ],
  };

  // 单击互动台词（参考 agent-critter：头部/身体分开）
  const HEAD_TEXTS = ['嘿嘿，痒~', '摸头会长不高哦！', '（眯眼）舒服~', '再摸要收费了！', '（蹭蹭手）'];
  const BODY_TEXTS = [
    '戳我干嘛~', '喵！', '别闹，正忙着呢', '有什么事吗老师？',
    '（打滚）', '哼，不理你', '再戳就咬你哦', '嗯？叫我吗？',
    '（伸懒腰）今天天气不错~', '盯——', '干嘛啦', '再戳我要生气了',
    '别摸了，工作还没做完…', '（竖起耳朵）有情况？',
  ];
  const CLICK_ACTIONS = ['interact-jumping', 'interact-waiting', 'interact-review'];

  const SKIN_MAP = {
    default: '../assets/skins/hina_default_portrait.webp',
    swimsuit: '../assets/skins/hina_swimsuit_portrait.webp',
    dress: '../assets/skins/hina_dress_portrait.webp',
  };

  const VOICE_GROUPS = {
    victory: ['战斗_战斗胜利1.ogg', '战斗_战斗胜利2.ogg'],
    stage: ['战斗_关卡完成1.ogg', '战斗_关卡完成2.ogg'],
    random: null,
  };

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  // ---------- 设置应用 ----------
  function applySettings(s) {
    settings = { ...settings, ...s };
    if (SKIN_MAP[settings.skin]) hinaImg.src = SKIN_MAP[settings.skin];
    // 大小：只用 CSS 变量缩放日奈立绘，UI 控件（气泡/状态栏/按钮）保持固定位置
    document.documentElement.style.setProperty('--pet-scale', settings.scale);
    document.body.style.transform = 'none';
  }

  // ---------- 气泡 ----------
  let bubbleTimer = null;
  function showBubble(text, cls, duration) {
    bubbleText.textContent = text;
    bubble.classList.add('show');
    if (cls) bubble.classList.add(cls);
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => {
      bubble.classList.remove('show', 'celebrate');
    }, duration || 3500);
  }

  // ---------- 状态更新 ----------
  function setState(s, payload) {
    state = s;
    petEl.className = 'pet ' + s;
    statusDot.className = 'dot' + (s === 'working' ? ' working' : s === 'done' ? ' done' : '');

    if (s === 'idle') {
      statusText.textContent = '等待会话…';
      if (!(payload && payload.silent)) showBubble(pick(LINES.idle), '', 3000);
    } else if (s === 'working') {
      statusText.textContent = '会话进行中';
      if (payload && payload.reason === 'session-switch') {
        showBubble('检测到新的会话，开始盯着啦！', '', 3000);
      } else if (payload && payload.reason === 'turn-end') {
        showBubble('收到新任务，开工！', '', 2000);
      } else if (Math.random() < 0.25) {
        showBubble(pick(LINES.working), '', 2600);
      }
    } else if (s === 'celebrate') {
      statusText.textContent = '任务完成！';
      showBubble(pick(LINES.celebrate), 'celebrate', 5000);
      launchConfetti();
      playCelebrateVoice();
    }
  }

  // ---------- 互动动作（临时叠加在日奈身上，参考 agent-critter setState） ----------
  let interactTimer = null;
  function playInteract(action, ms) {
    clearTimeout(interactTimer);
    petEl.classList.remove('interact-waving', 'interact-jumping', 'interact-waiting', 'interact-review', 'interact-sleep');
    if (action) {
      petEl.classList.add(action);
      interactTimer = setTimeout(() => {
        petEl.classList.remove('interact-waving', 'interact-jumping', 'interact-waiting', 'interact-review', 'interact-sleep');
      }, ms || 2000);
    }
  }

  // ---------- 庆祝粒子 ----------
  const COLORS = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#ff9a9e', '#a18cd1', '#f7b733'];
  function launchConfetti() {
    confetti.innerHTML = '';
    for (let i = 0; i < 28; i++) {
      const s = document.createElement('span');
      s.style.left = Math.random() * 100 + '%';
      s.style.background = COLORS[Math.floor(Math.random() * COLORS.length)];
      s.style.animationDelay = (Math.random() * 0.9) + 's';
      s.style.animationDuration = (2 + Math.random() * 1.6) + 's';
      s.style.transform = `rotate(${Math.random() * 360}deg)`;
      confetti.appendChild(s);
    }
    setTimeout(() => { confetti.innerHTML = ''; }, 5000);
  }

  // ---------- 语音 ----------
  async function playCelebrateVoice() {
    if (!config.hasVoice || !settings.soundEnabled) return;
    let candidates;
    if (settings.voiceGroup === 'random' || !VOICE_GROUPS[settings.voiceGroup]) {
      candidates = await window.hina.voiceList();
    } else {
      const all = await window.hina.voiceList();
      candidates = all.filter(f => VOICE_GROUPS[settings.voiceGroup].some(p => f.includes(p)));
      if (!candidates.length) candidates = all;
    }
    if (!candidates.length) return;
    const file = candidates[lastCelebrateIdx % candidates.length];
    lastCelebrateIdx++;
    await playVoice('../assets/voice/jp/' + file);
  }

  function playVoice(src) {
    return new Promise((resolve) => {
      voiceAudio.src = src;
      voiceAudio.volume = settings.volume;
      voiceAudio.onended = () => resolve(true);
      voiceAudio.onerror = () => resolve(false);
      voiceAudio.play().then(() => setTimeout(() => resolve(true), 500)).catch(() => resolve(false));
    });
  }

  // ---------- 交互：单击互动 + 双击状态 + 右键开设置 + 拖拽 ----------
  function setupInteractions() {
    settingsBtn.addEventListener('click', () => window.hina.openSettings());
    statusPill.addEventListener('click', () => window.hina.openSettings());

    // 右键：直接打开完整设置窗口（不再用单独的右键菜单）
    petEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      window.hina.openSettings();
    });

    // 拖拽：mousedown 启动主进程轮询（16ms 采样鼠标，坐标变化才 setPosition，平滑跟随）
    // 渲染层只负责启停 + wasDrag 判定（区分点击 vs 拖拽）
    let dragging = false, wasDrag = false, startX = 0, startY = 0;
    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      // 按钮区域不触发拖拽
      if (e.target.closest('#settingsBtn, #statusPill')) return;
      dragging = true;
      wasDrag = false;
      startX = e.screenX; startY = e.screenY;
      window.hina.dragStart(); // 主进程开始轮询跟随鼠标
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.screenX - startX, dy = e.screenY - startY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) wasDrag = true;
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      window.hina.dragEnd(); // 主进程停止轮询
      if (wasDrag) {
        const msg = (state === 'idle') ? '哎呀，轻点拽~ 😵' : '别打扰我干活！';
        showBubble(msg, '', 2000);
        if (state === 'idle') playInteract('interact-waving', 2000);
      }
    });
    // 失焦保护：窗口失焦时也结束拖拽
    window.addEventListener('blur', () => {
      if (dragging) {
        dragging = false;
        window.hina.dragEnd();
      }
    });

    // 单击互动（位置区分头/身体）
    let clickBusy = false;
    petEl.addEventListener('click', (e) => {
      if (wasDrag) return;
      if (state !== 'idle') return; // 工作中不互动
      if (clickBusy) return;
      clickBusy = true;
      const rect = petEl.getBoundingClientRect();
      const y = (e.clientY - rect.top) / rect.height;
      let text, action;
      if (y < 0.3) {
        text = pick(HEAD_TEXTS);
        action = 'interact-waving';
      } else {
        text = pick(BODY_TEXTS);
        action = pick(CLICK_ACTIONS);
      }
      showBubble(text, '', 3000);
      playInteract(action, 2000);
      setTimeout(() => { clickBusy = false; }, 2000);
    });

    // 双击显示会话状态
    petEl.addEventListener('dblclick', (e) => {
      if (wasDrag) return;
      const map = { idle: '等待会话…', working: '会话进行中', celebrate: '任务完成！' };
      showBubble(`当前状态：${map[state] || state}`, '', 2500);
    });
  }

  // ---------- 初始化 ----------
  async function init() {
    config = await window.hina.getConfig();
    settings = { ...settings, ...(config.settings || {}) };
    applySettings(settings);

    window.hina.onState((payload) => {
      if (payload.state === 'celebrate') setState('celebrate', payload);
      else setState(payload.state, payload);
    });
    window.hina.onAction((payload) => {
      if (payload === 'celebrate') setState('celebrate', {});
    });
    window.hina.onSettings((s) => applySettings(s));

    setState('idle', { silent: true });
    setupInteractions();

    setInterval(() => {
      if (state === 'idle') showBubble(pick(LINES.idle), '', 2800);
    }, 25000);
  }

  init();
})();
