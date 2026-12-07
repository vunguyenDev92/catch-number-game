(() => {
  const $ = (id) => document.getElementById(id);
  const arena = $('arena'), answer = $('answer'), modal = $('modal');
  const scoreEl = $('score'), waveEl = $('wave'), heartsEl = $('hearts');
  const comboEl = $('combo'), toastEl = $('toast'), bestLine = $('bestLine');
  const skins = ['#f5ba99', '#e4a47e', '#d98f73', '#f5caa7'];
  const shirts = ['#72d5ca', '#f3a753', '#e9699d', '#ae96e5', '#81bded'];
  const hairs = ['#443065', '#643759', '#392b56', '#7b4660'];
  const lanes = [17, 38, 62, 83];
  let enemies = [], typed = '', score = 0, hearts = 3, combo = 0, wave = 1;
  let running = false, lastTime = 0, spawnClock = 0, elapsed = 0, nextId = 1;
  let audioOn = true, audioContext = null, best = 0;
  try { best = Number(localStorage.getItem('so-tren-tran-best')) || 0; } catch (_) {}
  bestLine.textContent = `KỶ LỤC: ${best} ĐIỂM`;

  const rand = (max) => Math.floor(Math.random() * max);
  function sound(kind) {
    if (!audioOn) return;
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      const ctx = audioContext, now = ctx.currentTime;
      const notes = kind === 'hit' ? [520, 760] : kind === 'hurt' ? [200, 145] : [230];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = kind === 'hurt' ? 'sawtooth' : 'sine';
        osc.frequency.setValueAtTime(freq, now + i * .065);
        gain.gain.setValueAtTime(.0001, now + i * .065);
        gain.gain.exponentialRampToValueAtTime(.07, now + i * .065 + .012);
        gain.gain.exponentialRampToValueAtTime(.0001, now + i * .065 + .13);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + i * .065); osc.stop(now + i * .065 + .14);
      });
    } catch (_) {}
  }
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove('show'); void toastEl.offsetWidth;
    toastEl.classList.add('show');
  }
  function updateHud() {
    scoreEl.textContent = score;
    waveEl.textContent = wave;
    heartsEl.textContent = Array.from({length: 3}, (_, i) => i < hearts ? '♥' : '♡').join(' ');
    heartsEl.setAttribute('aria-label', `${hearts} mạng`);
    comboEl.innerHTML = `COMBO <b>×${Math.max(1, combo)}</b>`;
  }
  function updateAnswer() {
    answer.innerHTML = typed ? `${typed}<span class="cursor"></span>` : '<span class="placeholder">SỐ CỦA BẠN</span><span class="cursor"></span>';
    answer.setAttribute('aria-label', typed ? `Số đã nhập: ${typed}` : 'Chưa nhập số');
  }
  function enemyMarkup(number, skin, shirt, hair) {
    return `<div class="enemy-shadow"></div><div class="enemy-arm left"></div><div class="enemy-arm right"></div><div class="enemy-body"></div><div class="enemy-head"></div><div class="enemy-hair"></div><div class="enemy-number">${number}</div><div class="enemy-eyes"><i></i><i></i></div><div class="enemy-mouth"></div>`;
  }
  function spawn() {
    if (enemies.length >= 6) return;
    const occupied = new Set(enemies.filter(e => e.progress < .38).map(e => e.lane));
    const available = lanes.map((_, i) => i).filter(i => !occupied.has(i));
    if (!available.length) return;
    const lane = available[rand(available.length)];
    const used = new Set(enemies.map(e => e.number));
    let number;
    do { number = 1 + rand(wave < 3 ? 39 : 99); } while (used.has(number));
    const el = document.createElement('div');
    el.className = 'enemy';
    el.style.setProperty('--skin', skins[rand(skins.length)]);
    el.style.setProperty('--shirt', shirts[rand(shirts.length)]);
    el.style.setProperty('--hair', hairs[rand(hairs.length)]);
    el.innerHTML = enemyMarkup(number);
    el.setAttribute('aria-label', `Đối thủ số ${number}`);
    arena.appendChild(el);
    enemies.push({id: nextId++, number, lane, progress: 0, el});
    renderEnemy(enemies[enemies.length - 1]);
  }
  function renderEnemy(enemy) {
    const p = enemy.progress;
    enemy.el.style.left = `${50 + (lanes[enemy.lane] - 50) * (.55 + p * .65)}%`;
    const height = $('world').clientHeight;
    const start = Math.max(150, height * .33);
    enemy.el.style.top = `${start + p * (height * .84 - start)}px`;
    enemy.el.style.setProperty('--scale', (.56 + p * .64).toFixed(3));
    enemy.el.style.zIndex = String(Math.round(p * 100));
  }
  function removeEnemy(enemy, kind) {
    enemies = enemies.filter(e => e.id !== enemy.id);
    enemy.el.classList.add(kind);
    setTimeout(() => enemy.el.remove(), 300);
  }
  function hurt() {
    hearts--; combo = 0; updateHud(); sound('hurt'); showToast('MẤT 1 MẠNG!');
    if (hearts <= 0) endGame();
  }
  function tick(time) {
    if (!running) return;
    const dt = Math.min((time - lastTime) / 1000 || 0, .05);
    lastTime = time; elapsed += dt; spawnClock += dt;
    const newWave = 1 + Math.floor(elapsed / 22);
    if (newWave !== wave) { wave = newWave; updateHud(); showToast(`LƯỢT ${wave}!`); }
    const interval = Math.max(.75, 1.95 - wave * .13);
    if (spawnClock >= interval) { spawnClock = 0; spawn(); }
    const speed = .085 + Math.min(wave - 1, 8) * .013;
    for (const enemy of [...enemies]) {
      enemy.progress += dt * speed;
      renderEnemy(enemy);
      if (enemy.progress >= 1) { removeEnemy(enemy, 'escape'); hurt(); }
    }
    if (running) requestAnimationFrame(tick);
  }
  function input(key) {
    if (!running) return;
    if (key === 'clear') typed = '';
    else if (key === 'delete') typed = typed.slice(0, -1);
    else if (/^[0-9]$/.test(key) && typed.length < 2) typed += key;
    updateAnswer();
  }
  function submit() {
    if (!running || !typed) return;
    const number = Number(typed);
    const match = enemies.filter(e => e.number === number).sort((a,b) => b.progress - a.progress)[0];
    typed = ''; updateAnswer();
    if (match) {
      removeEnemy(match, 'hit'); combo++;
      const points = 10 + Math.min(combo - 1, 9) * 2;
      score += points; updateHud(); sound('hit');
      showToast(combo > 2 ? `COMBO ×${combo}  +${points}` : `CHUẨN! +${points}`);
    } else {
      combo = 0; updateHud(); sound('wrong'); showToast('SAI SỐ!');
      answer.classList.remove('error'); void answer.offsetWidth; answer.classList.add('error');
    }
  }
  function startGame() {
    enemies.forEach(e => e.el.remove()); enemies = [];
    typed = ''; score = 0; hearts = 3; combo = 0; wave = 1;
    elapsed = 0; spawnClock = 0; nextId = 1; running = true;
    updateHud(); updateAnswer(); modal.classList.add('hidden');
    spawn(); lastTime = performance.now(); requestAnimationFrame(tick);
  }
  function endGame() {
    running = false;
    if (score > best) { best = score; try { localStorage.setItem('so-tren-tran-best', String(best)); } catch (_) {} }
    $('modalTitle').innerHTML = 'HẾT<br><em>VÁN!</em>';
    $('modalText').textContent = `Bạn ghi được ${score} điểm và vượt qua ${wave} lượt. Thử lại để phá kỷ lục nhé!`;
    $('startButton').innerHTML = 'CHƠI LẠI <span>✦</span>';
    bestLine.textContent = `KỶ LỤC: ${best} ĐIỂM`;
    setTimeout(() => modal.classList.remove('hidden'), 450);
  }
  document.querySelectorAll('[data-key]').forEach(button => button.addEventListener('click', () => input(button.dataset.key)));
  $('submit').addEventListener('click', submit);
  $('startButton').addEventListener('click', startGame);
  $('soundToggle').addEventListener('click', () => { audioOn = !audioOn; $('soundToggle').textContent = audioOn ? '♫' : '×'; $('soundToggle').setAttribute('aria-label', audioOn ? 'Tắt âm thanh' : 'Bật âm thanh'); });
  document.addEventListener('keydown', event => {
    if (event.key >= '0' && event.key <= '9') input(event.key);
    else if (event.key === 'Backspace') { event.preventDefault(); input('delete'); }
    else if (event.key === 'Escape') input('clear');
    else if (event.key === 'Enter') { if (running) submit(); else startGame(); }
  });
  updateHud(); updateAnswer();
})();
