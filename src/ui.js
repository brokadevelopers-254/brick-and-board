import {
  DAILY_REWARDS,
  PETS,
  PET_DRAW_COST,
  PET_BY_ID,
  RARITY_LABEL,
  UPGRADES,
  petOddsPercent,
  petSpeedBonus,
  rewardChips,
  rewardText,
  upgradeSpeedBonus,
} from './data.js';

// ---------------------------------------------------------------------------
// DOM / HUD / modal presentation. All game rules stay in main.js.
// ---------------------------------------------------------------------------

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatRunTime(ms) {
  if (ms == null) return '--:--';
  const total = Math.max(0, ms) / 1000;
  const m = Math.floor(total / 60);
  const s = (total % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

function rewardMarkup(reward) {
  return rewardChips(reward)
    .map((chip) => {
      const icon = chip.type === 'coin' ? '◉' : chip.type === 'gem' ? '◆' : '▲';
      return `<span class="reward-chip ${chip.type}">${icon} ${escapeHtml(chip.label)}</span>`;
    })
    .join('');
}

export class GameUI {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.modalRoot = document.querySelector('#modal-root');
    this.toastStack = document.querySelector('#toast-stack');
    this.announcement = document.querySelector('#announcement');
    this.flashLayer = document.querySelector('#flash-layer');
    this.startScreen = document.querySelector('#start-screen');
    this.interaction = document.querySelector('#interaction-prompt');
    this.interactionText = document.querySelector('#interaction-text');
    this.dailyDot = document.querySelector('#daily-dot');
    this.modalType = null;
    this.modalClose = null;
    this.previousFocus = null;
    this.dailyTimer = null;
    this.dailyDeadline = 0;
    this.announcementTimer = null;
    this.lastFocus = null;

    this.el = {
      level: document.querySelector('#level-value'),
      xpFill: document.querySelector('#xp-fill'),
      xpLabel: document.querySelector('#xp-label'),
      money: document.querySelector('#money-value'),
      gems: document.querySelector('#gems-value'),
      wins: document.querySelector('#wins-value'),
      courseCount: document.querySelector('#course-count'),
      courseStatus: document.querySelector('#course-status'),
      courseTimer: document.querySelector('#course-timer'),
      courseTrack: document.querySelector('#course-track'),
      speedValue: document.querySelector('#speed-value'),
      speedFill: document.querySelector('#speed-fill'),
      speedBonus: document.querySelector('#speed-bonus'),
      muteIcon: document.querySelector('#mute-icon'),
      muteButton: document.querySelector('#btn-mute'),
      volume: document.querySelector('#volume-slider'),
      startButton: document.querySelector('#btn-start'),
      dailyButton: document.querySelector('#btn-daily'),
      petsButton: document.querySelector('#btn-pets'),
    };

    this.el.startButton?.addEventListener('click', () => this.callbacks.onStart?.());
    this.el.dailyButton?.addEventListener('click', () => this.callbacks.onOpenDaily?.());
    this.el.petsButton?.addEventListener('click', () => this.callbacks.onOpenPets?.());
    this.el.muteButton?.addEventListener('click', () => this.callbacks.onToggleMute?.());
    this.el.volume?.addEventListener('input', (event) => {
      this.callbacks.onVolumeChange?.(Number(event.target.value) / 100);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.isModalOpen()) {
        event.preventDefault();
        this.closeModal();
      }
      if (event.key === 'Tab' && this.isModalOpen()) this.trapFocus(event);
    });
  }

  // -------------------------------------------------------------------------
  // Start screen / HUD
  // -------------------------------------------------------------------------
  hideStartScreen() {
    if (!this.startScreen) return;
    this.startScreen.classList.add('is-leaving');
    window.setTimeout(() => {
      this.startScreen.hidden = true;
      this.startScreen.classList.remove('is-leaving');
    }, 380);
  }

  isStartScreenVisible() {
    return Boolean(this.startScreen && !this.startScreen.hidden);
  }

  updateStats(state, xpNeeded) {
    const { player } = state;
    if (this.el.level) this.el.level.textContent = String(player.level);
    if (this.el.money) this.el.money.textContent = String(player.money);
    if (this.el.gems) this.el.gems.textContent = String(player.gems);
    if (this.el.wins) this.el.wins.textContent = String(player.wins);
    const ratio = xpNeeded > 0 ? Math.min(1, player.xp / xpNeeded) : 0;
    if (this.el.xpFill) this.el.xpFill.style.width = `${ratio * 100}%`;
    if (this.el.xpLabel) this.el.xpLabel.textContent = `${player.xp} / ${xpNeeded} XP`;
  }

  updateCourse(progress, total, status, elapsedMs = null) {
    if (this.el.courseCount) this.el.courseCount.textContent = `${progress} / ${total}`;
    if (this.el.courseStatus) this.el.courseStatus.textContent = status;
    if (this.el.courseTimer) this.el.courseTimer.textContent = formatRunTime(elapsedMs);
    if (!this.el.courseTrack) return;
    const pips = [...this.el.courseTrack.querySelectorAll('.course-pip')];
    while (pips.length < total) {
      const pip = document.createElement('span');
      pip.className = 'course-pip';
      this.el.courseTrack.append(pip);
      pips.push(pip);
    }
    pips.forEach((pip, index) => {
      pip.classList.toggle('done', index < progress);
      pip.classList.toggle('active', index === Math.min(progress, total - 1) && progress < total);
      pip.classList.toggle('finish', index === total - 1);
    });
  }

  updateSpeed(kmh, ratio, bonusPercent) {
    if (this.el.speedValue) this.el.speedValue.textContent = String(Math.max(0, Math.round(kmh)));
    if (this.el.speedFill) this.el.speedFill.style.width = `${Math.min(1, Math.max(0, ratio)) * 100}%`;
    if (this.el.speedBonus) this.el.speedBonus.textContent = `+${Math.round(bonusPercent * 100)}% BOOST`;
  }

  setDailyAvailable(available) {
    if (!this.dailyDot) return;
    this.dailyDot.classList.toggle('is-on', Boolean(available));
    this.dailyDot.hidden = !available;
  }

  setMuted(muted, volume = 0.65) {
    if (this.el.muteButton) this.el.muteButton.setAttribute('aria-pressed', String(Boolean(muted)));
    if (this.el.muteIcon) this.el.muteIcon.textContent = muted || volume <= 0 ? '🔇' : volume < 0.35 ? '🔈' : '🔊';
  }

  setVolume(volume) {
    if (this.el.volume) this.el.volume.value = String(Math.round(volume * 100));
    this.setMuted(this.el.muteButton?.getAttribute('aria-pressed') === 'true', volume);
  }

  showInteraction(text) {
    if (!this.interaction) return;
    this.interaction.hidden = false;
    if (this.interactionText) this.interactionText.textContent = text;
  }

  hideInteraction() {
    if (this.interaction) this.interaction.hidden = true;
  }

  // -------------------------------------------------------------------------
  // Feedback
  // -------------------------------------------------------------------------
  toast(message, type = 'good', duration = 3200) {
    if (!this.toastStack) return;
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    const icon = type === 'bad' ? '✕' : type === 'reward' ? '★' : '✓';
    node.innerHTML = `<span class="toast-icon" aria-hidden="true">${icon}</span><span>${escapeHtml(message)}</span>`;
    this.toastStack.append(node);
    window.setTimeout(() => {
      node.classList.add('is-out');
      window.setTimeout(() => node.remove(), 260);
    }, duration);
  }

  announce(kicker, title, sub = '', duration = 1700) {
    if (!this.announcement) return;
    window.clearTimeout(this.announcementTimer);
    const kickerEl = document.querySelector('#announcement-kicker');
    const titleEl = document.querySelector('#announcement-title');
    const subEl = document.querySelector('#announcement-sub');
    if (kickerEl) kickerEl.textContent = kicker;
    if (titleEl) titleEl.textContent = title;
    if (subEl) subEl.textContent = sub;
    this.announcement.hidden = false;
    this.announcement.classList.remove('announce-in');
    // Force reflow so the pop animation can replay.
    void this.announcement.offsetWidth;
    this.announcement.classList.add('announce-in');
    this.announcementTimer = window.setTimeout(() => {
      this.announcement.hidden = true;
      this.announcement.classList.remove('announce-in');
    }, duration);
  }

  flash(type = 'good') {
    if (!this.flashLayer) return;
    this.flashLayer.className = type === 'bad' ? 'flash-bad' : 'flash-good';
    window.setTimeout(() => {
      this.flashLayer.className = '';
    }, 520);
  }

  burstConfetti(count = 26) {
    const colors = ['#ffd93d', '#ff5ea8', '#52f2a8', '#2f6bff', '#8c5bff', '#fff6dc'];
    for (let i = 0; i < count; i += 1) {
      const bit = document.createElement('span');
      bit.className = 'confetti-bit';
      bit.style.left = `${10 + Math.random() * 80}%`;
      bit.style.background = colors[i % colors.length];
      bit.style.animationDelay = `${Math.random() * 0.18}s`;
      bit.style.setProperty('--drift', `${(Math.random() - 0.5) * 180}px`);
      bit.style.setProperty('--spin', `${Math.random() * 720 - 360}deg`);
      document.body.append(bit);
      window.setTimeout(() => bit.remove(), 1500);
    }
  }

  // -------------------------------------------------------------------------
  // Modal shell
  // -------------------------------------------------------------------------
  isModalOpen() {
    return Boolean(this.modalType);
  }

  openModalShell({ type, className = '', kicker, title, subtitle = '', body, onClose = null }) {
    this.closeModal(false);
    this.previousFocus = document.activeElement;
    this.modalType = type;
    this.modalClose = onClose;
    this.modalRoot.innerHTML = `
      <div class="modal-backdrop" data-modal-backdrop>
        <section class="modal-card ${className}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
          <header class="modal-head">
            <div>
              <p class="modal-kicker">${escapeHtml(kicker)}</p>
              <h2 class="modal-title">${escapeHtml(title)}</h2>
              ${subtitle ? `<p class="modal-subtitle">${subtitle}</p>` : ''}
            </div>
            <button class="modal-close" type="button" aria-label="Close">×</button>
          </header>
          <div class="modal-body">${body}</div>
        </section>
      </div>`;
    const backdrop = this.modalRoot.querySelector('[data-modal-backdrop]');
    backdrop?.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) this.closeModal();
    });
    this.modalRoot.querySelector('.modal-close')?.addEventListener('click', () => this.closeModal());
    window.setTimeout(() => {
      const focusTarget =
        this.modalRoot.querySelector('[data-autofocus]') ||
        this.modalRoot.querySelector('.modal-close') ||
        this.modalRoot.querySelector('button');
      focusTarget?.focus({ preventScroll: true });
    }, 30);
  }

  closeModal(notify = true) {
    if (!this.modalType) return;
    const onClose = this.modalClose;
    this.modalType = null;
    this.modalClose = null;
    this.stopDailyCountdown();
    this.modalRoot.innerHTML = '';
    if (this.previousFocus?.isConnected) this.previousFocus.focus({ preventScroll: true });
    this.previousFocus = null;
    if (notify) onClose?.();
  }

  trapFocus(event) {
    const focusables = [...this.modalRoot.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(
      (node) => !node.disabled && !node.hidden,
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // -------------------------------------------------------------------------
  // Pets
  // -------------------------------------------------------------------------
  openPetModal({ state, onDraw, onClose }) {
    const owned = new Set(state.pets);
    const cards = PETS.map((pet) => {
      const odds = petOddsPercent(pet);
      return `
        <article class="pet-card rarity-${pet.rarity} ${owned.has(pet.id) ? 'owned' : ''}" data-pet-id="${pet.id}" style="--pet-color:${pet.color};--pet-accent:${pet.accent}">
          <div class="pet-art"><span aria-hidden="true">${pet.emoji}</span><i class="pet-owned-flag">OWNED</i></div>
          <div class="pet-name">${escapeHtml(pet.name)}</div>
          <div class="pet-odds"><span>${RARITY_LABEL[pet.rarity]}</span><strong>${odds % 1 === 0 ? odds : odds.toFixed(0)}%</strong></div>
          <div class="odds-bar" aria-hidden="true"><span style="width:${odds}%"></span></div>
          <div class="pet-bonus">+${Math.round(pet.speedBonus * 100)}% SPEED</div>
        </article>`;
    }).join('');

    this.openModalShell({
      type: 'pets',
      className: 'pet-modal',
      kicker: 'FLOATING FRIENDS',
      title: 'PET PALS',
      subtitle: 'Every pal adds permanent speed. Odds shown are the exact draw odds.',
      body: `
        <div class="pet-layout">
          <div class="pet-grid">${cards}</div>
          <aside class="draw-zone">
            <div class="draw-reveal" id="draw-reveal">
              <div class="draw-placeholder"><span>?</span><small>WHO'S IT GONNA BE?</small></div>
            </div>
            <div class="draw-copy">
              <strong>MYSTERY PAL</strong>
              <span class="draw-cost">◉ ${PET_DRAW_COST} COINS</span>
            </div>
            <button class="draw-button" id="pet-draw-button" type="button" data-autofocus>DRAW A PAL</button>
            <p class="purchase-error" id="pet-error" hidden></p>
            <p class="draw-fineprint">Duplicates pay <strong>10 gems</strong> instead. Current pet boost: <strong>+${Math.round(petSpeedBonus(state.pets) * 100)}%</strong>.</p>
          </aside>
        </div>`,
      onClose,
    });
    this.modalRoot.querySelector('#pet-draw-button')?.addEventListener('click', () => onDraw());
  }

  setPetDrawing(drawing) {
    const button = this.modalRoot.querySelector('#pet-draw-button');
    if (!button) return;
    button.disabled = drawing;
    button.textContent = drawing ? 'SHAKING THE BAG…' : 'DRAW A PAL';
  }

  setPetError(message) {
    const node = this.modalRoot.querySelector('#pet-error');
    if (!node) return;
    node.hidden = !message;
    node.textContent = message || '';
    if (message) {
      node.classList.remove('is-shaking');
      void node.offsetWidth;
      node.classList.add('is-shaking');
    }
  }

  showPetReveal(pet, { duplicate = false, gems = 0 } = {}) {
    const reveal = this.modalRoot.querySelector('#draw-reveal');
    if (!reveal) return;
    reveal.className = `draw-reveal revealed rarity-${pet.rarity}`;
    reveal.innerHTML = `
      <div class="draw-result" style="--pet-color:${pet.color};--pet-accent:${pet.accent}">
        <span class="draw-emoji" aria-hidden="true">${pet.emoji}</span>
        <strong>${escapeHtml(pet.name)}</strong>
        <small>${RARITY_LABEL[pet.rarity]} · +${Math.round(pet.speedBonus * 100)}% SPEED</small>
        ${duplicate ? `<em>DUPLICATE! +${gems} GEMS</em>` : '<em>NEW PAL JOINED!</em>'}
      </div>`;
  }

  refreshPetModal(state) {
    if (this.modalType !== 'pets') return;
    const owned = new Set(state.pets);
    this.modalRoot.querySelectorAll('[data-pet-id]').forEach((card) => {
      card.classList.toggle('owned', owned.has(card.dataset.petId));
    });
    const fineprint = this.modalRoot.querySelector('.draw-fineprint');
    if (fineprint) {
      fineprint.innerHTML = `Duplicates pay <strong>10 gems</strong> instead. Current pet boost: <strong>+${Math.round(petSpeedBonus(state.pets) * 100)}%</strong>.`;
    }
  }

  // -------------------------------------------------------------------------
  // Daily rewards
  // -------------------------------------------------------------------------
  openDailyModal({ state, daily, onClaim, onClose }) {
    const claimed = daily.claimedToday;
    const current = daily.dayIndex;
    const cards = DAILY_REWARDS.map((reward, index) => {
      const isClaimed = index < current || (index === current && claimed);
      const isToday = index === current && !claimed;
      return `
        <article class="day-card ${isClaimed ? 'claimed' : ''} ${isToday ? 'today' : ''} ${!isClaimed && !isToday ? 'locked' : ''}">
          <span class="day-label">DAY ${index + 1}</span>
          <div class="day-reward">${rewardMarkup(reward)}</div>
          <span class="day-state">${isClaimed ? 'CLAIMED' : isToday ? 'READY' : 'LOCKED'}</span>
        </article>`;
    }).join('');
    this.openModalShell({
      type: 'daily',
      className: 'daily-modal',
      kicker: 'STREET STIPEND',
      title: 'DAILY DROP',
      subtitle: 'Seven days of plaza perks. Claim today, come back after midnight.',
      body: `
        <div class="daily-grid">${cards}</div>
        <div class="claim-row">
          <div class="countdown-box">
            <span>NEXT DROP IN</span>
            <strong class="daily-countdown" id="daily-countdown">--:--:--</strong>
          </div>
          <button class="claim-button" id="daily-claim-button" type="button" ${claimed ? 'disabled' : ''} data-autofocus>
            ${claimed ? 'CLAIMED TODAY' : `CLAIM DAY ${current + 1}`}
          </button>
        </div>
        <p class="purchase-error" id="daily-error" hidden></p>`,
      onClose,
    });
    this.startDailyCountdown(daily.nextResetMs);
    this.modalRoot.querySelector('#daily-claim-button')?.addEventListener('click', () => onClaim());
  }

  startDailyCountdown(ms) {
    this.stopDailyCountdown();
    this.dailyDeadline = Date.now() + Math.max(0, ms);
    const tick = () => {
      const node = this.modalRoot.querySelector('#daily-countdown');
      if (!node) return;
      node.textContent = formatClock(this.dailyDeadline - Date.now());
    };
    tick();
    this.dailyTimer = window.setInterval(tick, 1000);
  }

  stopDailyCountdown() {
    if (this.dailyTimer) window.clearInterval(this.dailyTimer);
    this.dailyTimer = null;
  }

  refreshDailyModal(state, daily) {
    if (this.modalType !== 'daily') return;
    const button = this.modalRoot.querySelector('#daily-claim-button');
    if (!button) return;
    button.disabled = daily.claimedToday;
    button.textContent = daily.claimedToday ? 'CLAIMED TODAY' : `CLAIM DAY ${daily.dayIndex + 1}`;
    const cards = this.modalRoot.querySelectorAll('.day-card');
    cards.forEach((card, index) => {
      const isClaimed = index < daily.dayIndex || (index === daily.dayIndex && daily.claimedToday);
      const isToday = index === daily.dayIndex && !daily.claimedToday;
      card.classList.toggle('claimed', isClaimed);
      card.classList.toggle('today', isToday);
      card.classList.toggle('locked', !isClaimed && !isToday);
      const stateEl = card.querySelector('.day-state');
      if (stateEl) stateEl.textContent = isClaimed ? 'CLAIMED' : isToday ? 'READY' : 'LOCKED';
    });
    this.startDailyCountdown(daily.nextResetMs);
  }

  // -------------------------------------------------------------------------
  // Upgrades
  // -------------------------------------------------------------------------
  openUpgradeModal({ state, activeId = null, onBuy, onClose }) {
    const owned = new Set(state.upgrades);
    const cards = UPGRADES.map((upgrade) => {
      const isOwned = owned.has(upgrade.id);
      const isLocked = state.player.wins < upgrade.winsRequired;
      return `
        <article class="upgrade-card ${isOwned ? 'owned' : ''} ${isLocked ? 'locked' : ''} ${activeId === upgrade.id ? 'active' : ''}"
          data-upgrade-id="${upgrade.id}" style="--upgrade-color:${upgrade.color};--upgrade-accent:${upgrade.accent}">
          <div class="upgrade-icon" aria-hidden="true">${upgrade.short.slice(0, 1)}</div>
          <div class="upgrade-info">
            <div class="upgrade-title-row">
              <h3>${escapeHtml(upgrade.name)}</h3>
              <span class="upgrade-badge">${isOwned ? 'INSTALLED' : isLocked ? 'LOCKED' : 'READY'}</span>
            </div>
            <p>${escapeHtml(upgrade.blurb)}</p>
            <div class="upgrade-meta">
              <span class="upgrade-speed">+${Math.round(upgrade.speedBonus * 100)}% SPEED</span>
              <span class="upgrade-price">◉ ${upgrade.cost}</span>
              ${isLocked ? `<span class="upgrade-lock">NEEDS ${upgrade.winsRequired} WINS</span>` : ''}
            </div>
            <button class="upgrade-button" type="button" data-buy="${upgrade.id}" ${isOwned || isLocked ? 'disabled' : ''}>
              ${isOwned ? 'INSTALLED' : isLocked ? `${upgrade.winsRequired} WINS TO UNLOCK` : `INSTALL · ${upgrade.cost} COINS`}
            </button>
            <p class="purchase-error" id="upgrade-error-${upgrade.id}" hidden></p>
          </div>
        </article>`;
    }).join('');
    this.openModalShell({
      type: 'upgrades',
      className: 'upgrade-modal',
      kicker: 'SPEED GARAGE',
      title: 'BOARD UPGRADES',
      subtitle: `Wins unlock better hardware. Current boost: +${Math.round(upgradeSpeedBonus(state.upgrades) * 100)}%.`,
      body: `<div class="upgrade-list">${cards}</div>`,
      onClose,
    });
    this.modalRoot.querySelectorAll('[data-buy]').forEach((button) => {
      button.addEventListener('click', () => onBuy(button.dataset.buy));
    });
  }

  setUpgradeError(id, message) {
    const node = this.modalRoot.querySelector(`#upgrade-error-${id}`);
    if (!node) return;
    node.hidden = !message;
    node.textContent = message || '';
    if (message) {
      node.classList.remove('is-shaking');
      void node.offsetWidth;
      node.classList.add('is-shaking');
    }
  }

  refreshUpgradeModal(state) {
    if (this.modalType !== 'upgrades') return;
    const owned = new Set(state.upgrades);
    this.modalRoot.querySelectorAll('[data-upgrade-id]').forEach((card) => {
      const upgrade = UPGRADES.find((item) => item.id === card.dataset.upgradeId);
      if (!upgrade) return;
      const isOwned = owned.has(upgrade.id);
      const isLocked = state.player.wins < upgrade.winsRequired;
      card.classList.toggle('owned', isOwned);
      card.classList.toggle('locked', isLocked);
      const badge = card.querySelector('.upgrade-badge');
      if (badge) badge.textContent = isOwned ? 'INSTALLED' : isLocked ? 'LOCKED' : 'READY';
      const button = card.querySelector('.upgrade-button');
      if (button) {
        button.disabled = isOwned || isLocked;
        button.textContent = isOwned ? 'INSTALLED' : isLocked ? `${upgrade.winsRequired} WINS TO UNLOCK` : `INSTALL · ${upgrade.cost} COINS`;
      }
    });
  }

  // -------------------------------------------------------------------------
  // Convenience getters used by the game loop
  // -------------------------------------------------------------------------
  isBlocking() {
    return this.isStartScreenVisible() || this.isModalOpen();
  }
}

export { PET_BY_ID };
