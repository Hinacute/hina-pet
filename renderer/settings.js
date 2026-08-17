// settings.js — 设置面板逻辑
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const SKINS = [
    { key: 'default', label: '原版', img: '../assets/skins/hina_default_icon.webp' },
    { key: 'swimsuit', label: '泳装', img: '../assets/skins/hina_swimsuit_icon.webp' },
    { key: 'dress', label: '礼服', img: '../assets/skins/hina_dress_icon.webp' },
  ];
  const VOICE_GROUPS = {
    victory: ['战斗_战斗胜利1.ogg', '战斗_战斗胜利2.ogg'],
    stage: ['战斗_关卡完成1.ogg', '战斗_关卡完成2.ogg'],
    random: null, // null = 从全部随机
  };

  let settings = { scale: 1, volume: 0.8, soundEnabled: true, voiceGroup: 'victory', skin: 'default' };
  let voiceFiles = [];

  // ---------- UI 初始化 ----------
  function renderSkins() {
    const row = $('skinRow');
    row.innerHTML = '';
    SKINS.forEach(s => {
      const b = document.createElement('div');
      b.className = 'skin-btn' + (s.key === settings.skin ? ' active' : '');
      b.innerHTML = `<img src="${s.img}" /><span>${s.label}</span>`;
      b.onclick = () => {
        settings.skin = s.key;
        renderSkins();
        updatePreview();
        persist({ skin: s.key });
      };
      row.appendChild(b);
    });
  }

  function renderVoiceSeg() {
    document.querySelectorAll('#voiceSeg button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.vg === settings.voiceGroup);
    });
  }

  function renderAll() {
    $('scale').value = settings.scale;
    $('scaleVal').textContent = Math.round(settings.scale * 100) + '%';
    $('volume').value = settings.volume;
    $('volumeVal').textContent = Math.round(settings.volume * 100) + '%';
    $('soundToggle').checked = settings.soundEnabled;
    renderSkins();
    renderVoiceSeg();
    updatePreview();
  }

  // ---------- 实时预览 ----------
  const PREVIEW_SKIN = {
    default: '../assets/skins/hina_default_portrait.webp',
    swimsuit: '../assets/skins/hina_swimsuit_portrait.webp',
    dress: '../assets/skins/hina_dress_portrait.webp',
  };
  function updatePreview() {
    const img = $('previewImg');
    if (PREVIEW_SKIN[settings.skin]) img.src = PREVIEW_SKIN[settings.skin];
    // 预览框按 scale 缩放立绘（框高 130px，scale=1 时立绘约 120px）
    const base = 120;
    img.style.transform = `scale(${settings.scale})`;
  }

  // ---------- 事件 ----------
  function bindEvents() {
    $('scale').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      $('scaleVal').textContent = Math.round(v * 100) + '%';
      updatePreview();
      persist({ scale: v });
    });
    $('volume').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      $('volumeVal').textContent = Math.round(v * 100) + '%';
      persist({ volume: v });
    });
    $('soundToggle').addEventListener('change', (e) => {
      persist({ soundEnabled: e.target.checked });
    });
    document.querySelectorAll('#voiceSeg button').forEach(btn => {
      btn.onclick = () => {
        settings.voiceGroup = btn.dataset.vg;
        renderVoiceSeg();
        persist({ voiceGroup: btn.dataset.vg });
      };
    });
    $('previewBtn').addEventListener('click', () => {
      const file = pickVoice(settings.voiceGroup);
      if (file) playPreview('../assets/voice/jp/' + file);
    });
    $('doneBtn').addEventListener('click', () => window.close());
  }

  function pickVoice(group) {
    if (!voiceFiles.length) return null;
    if (group === 'random') {
      return voiceFiles[Math.floor(Math.random() * voiceFiles.length)];
    }
    const pool = VOICE_GROUPS[group] || VOICE_GROUPS.victory;
    const match = voiceFiles.filter(f => pool.some(p => f.includes(p)));
    return (match.length ? match : voiceFiles)[0];
  }

  function playPreview(src) {
    const a = $('previewAudio');
    a.src = src;
    a.volume = settings.volume;
    a.play().catch(() => {});
  }

  function persist(partial) {
    settings = { ...settings, ...partial };
    window.hina.saveSettings(partial).then(s => { settings = s; });
  }

  // ---------- 初始化 ----------
  async function init() {
    window.hina.getSettings().then(s => {
      settings = { ...settings, ...s };
      renderAll();
    });
    window.hina.onSettings((s) => {
      settings = { ...settings, ...s };
      renderAll();
    });
    voiceFiles = await window.hina.voiceList();
    bindEvents();
  }

  init();
})();
